import { ALWAYS, EASES, GROUPS, HINTS, isValid, TOKENS } from '/tune/tokens.js';

const WIDTH = 330;
const DRAFT = 'tune-draft';
const root = document.documentElement;

function el(tag, className, parent, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  parent?.append(node);
  return node;
}
function button(parent, text, run, className = '') {
  const node = el('button', className, parent, text);
  node.type = 'button';
  node.addEventListener('click', run);
  return node;
}
async function ask(path, value) {
  const response = await fetch(path, value === undefined ? undefined : { method: 'PUT', body: JSON.stringify(value) });
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.error);
  return answer;
}

// ---- Values ----

const state = await ask('/tune/state');
let saved = state.values; // what tokens.css says
let versions = state.versions;
let values = { ...saved }; // what's on screen
let original = false; // showing the saved look for comparison
const past = []; // for Undo
let dragging = false;

for (const [name, value] of Object.entries(readDraft())) {
  const token = TOKENS.find(one => one.name === name);
  if (token && isValid(token, value)) values[name] = value;
}
function readDraft() {
  try { return JSON.parse(localStorage.getItem(DRAFT)) ?? {}; } catch { return {}; }
}

const changes = () => Object.fromEntries(Object.entries(values).filter(([name, value]) => value !== saved[name]));

function show() {
  for (const [name, value] of Object.entries(original ? saved : values)) root.style.setProperty(`--${name}`, value);
  dispatchEvent(new Event('resize')); // haze is worked out when the page draws, so it has to draw again
}

// Every change goes through here. One drag of a slider is one step for Undo.
function change(next, { remember = true } = {}) {
  if (remember) past.push({ ...values });
  values = { ...values, ...next };
  original = false;
  localStorage.setItem(DRAFT, JSON.stringify(changes()));
  show();
  draw();
}

// ---- The panel ----

const host = el('div', '', document.body);
const shadow = host.attachShadow({ mode: 'open' });
const sheet = el('link', '', shadow);
sheet.rel = 'stylesheet';
sheet.href = '/tune/panel.css';
const panel = el('div', 'panel', shadow);
const bring = button(shadow, 'Tune', () => hide(false), 'show');

function hide(hidden) {
  panel.hidden = hidden;
  bring.hidden = !hidden;
  document.body.style.marginRight = hidden ? '' : `${WIDTH}px`;
}

const top = el('div', 'top', panel);
const head = el('div', 'line', top);
el('strong', '', head, 'Tune');
button(head, 'Hide', () => hide(true));
const tools = el('div', 'line', top);
const pickButton = button(tools, 'Pick on page', () => setPicking(!picking));
const undoButton = button(tools, 'Undo', () => { if (past.length) { const last = past.pop(); change(last, { remember: false }); } });
const originalButton = button(tools, 'Original', () => { original = !original; show(); draw(); });
const allButton = button(tools, 'Show all', () => filter(null));
const message = el('div', 'message', top);
message.setAttribute('role', 'status');

function say(text, bad = false) {
  message.textContent = text;
  message.classList.toggle('bad', bad);
}

const list = el('div', 'scroll', panel);
const rows = new Map();
for (const { title, tokens } of GROUPS) {
  const group = el('details', '', list);
  group.open = true;
  el('summary', '', group, title);
  for (const token of tokens) rows.set(token.name, makeRow(group, token));
  if (title === 'Comparison') button(el('div', 'extra', group), 'Play the slide', playSlide);
}

function makeRow(group, token) {
  const row = el('div', 'row', group);
  const label = el('label', '', row, token.label);
  const set = value => {
    if (!isValid(token, value)) return;
    change({ [token.name]: value }, { remember: !dragging });
    explain(token);
  };
  // `input` fires all the way through a drag, `change` once at the end.
  const live = (node, read) => {
    node.addEventListener('input', () => { const value = read(); if (isValid(token, value)) { set(value); dragging = true; } });
    node.addEventListener('change', () => { dragging = false; draw(); explain(token); });
    return node;
  };
  let update;
  if (token.type === 'color') {
    const swatch = live(el('input', '', row), () => swatch.value);
    swatch.type = 'color';
    const hex = live(el('input', '', row), () => `#${hex.value.trim().replace(/^#/, '').toLowerCase()}`);
    hex.type = 'text';
    hex.spellcheck = false;
    hex.setAttribute('aria-label', `${token.label}, hex`);
    update = value => { swatch.value = value; if (shadow.activeElement !== hex) hex.value = value; };
  } else if (token.type === 'ease') {
    const menu = live(el('select', '', row), () => menu.value);
    for (const [name, value] of Object.entries(EASES)) el('option', '', menu, name).value = value;
    update = value => { menu.value = value; };
  } else {
    const read = node => `${Number(node.value)}${token.unit}`;
    const slider = live(el('input', '', row), () => read(slider));
    const box = live(el('input', '', row), () => (box.value === '' ? '' : read(box)));
    slider.type = 'range';
    box.type = 'number';
    box.setAttribute('aria-label', `${token.label}${token.unit ? `, ${token.unit}` : ''}`);
    for (const node of [slider, box]) Object.assign(node, { min: token.min, max: token.max, step: token.step });
    update = value => { slider.value = parseFloat(value); if (shadow.activeElement !== box) box.value = parseFloat(value); };
  }
  const first = row.querySelector('input, select');
  first.id = `t-${token.name}`;
  label.htmlFor = first.id;
  const reset = button(row, '↺', () => change({ [token.name]: saved[token.name] }), 'reset');
  reset.setAttribute('aria-label', `Reset ${token.label}`);
  return { row, group, token, update };
}

// Says where to look when a change can't be seen from here.
let sample = null;
function explain({ name, at }) {
  const hint = HINTS[name];
  if (!hint) return;
  const friend = name.startsWith('friend');
  const seen = [...document.querySelectorAll(at)].some(node => node !== sample && node.offsetParent !== null
    && (!friend || node.closest('.comparing')));
  if (ALWAYS.has(name) || !seen) say(hint);
  if (name === 'faded' && !seen && !sample) {
    sample = [...document.querySelectorAll('.mine')].findLast(node => node.querySelector('.haze')) ?? null;
    sample?.classList.add('faded');
    setTimeout(() => { sample?.classList.remove('faded'); sample = null; }, 6000);
  }
}

const bottom = el('div', 'bottom', panel);
const versionList = el('div', '', bottom);
versionList.style.cssText = 'display:grid;gap:4px;max-height:120px;overflow-y:auto';
const keep = el('form', 'line', bottom);
const nameBox = el('input', 'grow', keep);
nameBox.placeholder = 'Name this version';
nameBox.maxLength = 40;
nameBox.setAttribute('aria-label', 'Version name');
el('button', '', keep, 'Keep');
keep.addEventListener('submit', async event => {
  event.preventDefault();
  const name = nameBox.value.trim();
  if (!name) return say('Give it a name first', true);
  await saveVersions([...versions.filter(one => one.name !== name), { name, values: { ...values } }], `Kept "${name}"`);
  nameBox.value = '';
});
const finish = el('div', 'line', bottom);
const resetButton = button(finish, 'Reset all', () => change({ ...saved }));
el('span', 'grow', finish);
const saveButton = button(finish, 'Save as default', async () => {
  try {
    await ask('/tune/save', changes());
    saved = { ...values };
    localStorage.removeItem(DRAFT);
    draw();
    say('Saved. These are the new defaults');
  } catch (error) { say(error.message, true); }
}, 'main');

async function saveVersions(next, done) {
  try {
    await ask('/tune/versions', next);
    versions = next;
    draw();
    say(done);
  } catch (error) { say(error.message, true); }
}

function draw() {
  const count = Object.keys(changes()).length;
  for (const { row, token, update } of rows.values()) {
    update((original ? saved : values)[token.name]);
    row.classList.toggle('changed', values[token.name] !== saved[token.name]);
  }
  originalButton.setAttribute('aria-pressed', original);
  originalButton.disabled = !count && !original;
  undoButton.disabled = !past.length;
  resetButton.disabled = !count;
  saveButton.disabled = !count;
  say(original ? 'Showing the saved look' : count ? `${count} ${count === 1 ? 'change' : 'changes'}, not saved yet` : 'No changes');
  versionList.replaceChildren(...versions.map(version => {
    const line = el('div', 'version');
    button(line, version.name, () => { change({ ...saved, ...version.values }); say(`Showing "${version.name}"`); });
    button(line, 'Delete', () => saveVersions(versions.filter(one => one !== version), `Deleted "${version.name}"`));
    return line;
  }));
}

// ---- Pick on page: click a part to see only its settings ----

let picking = false;
const outline = el('div', '', shadow);
outline.style.cssText = 'position:fixed;z-index:99;pointer-events:none;border:2px solid #6fb1ff;border-radius:4px;display:none';

function setPicking(on) {
  picking = on;
  pickButton.setAttribute('aria-pressed', on);
  root.style.cursor = on ? 'crosshair' : '';
  outline.style.display = 'none';
  if (on) say('Click any part of the page');
  else draw();
}

// The limit mark lets clicks through to the bar under it, so look for it by position.
function partAt(event) {
  const inside = [...document.querySelectorAll('.cross, .hit')].find(node => {
    const box = node.getBoundingClientRect();
    return getComputedStyle(node).opacity !== '0' && event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
  });
  return inside ?? document.elementsFromPoint(event.clientX, event.clientY).find(node => node !== host) ?? document.body;
}

function tokensFor(part) {
  const found = new Set();
  for (let node = part; node; node = node.parentElement) {
    const whole = node.matches('main, dialog, body, html');
    if (whole && found.size) break; // the page is behind everything, so only when nothing else matched
    for (const token of TOKENS) if (node.matches(token.at)) found.add(token.name);
    if (whole && found.size) break;
  }
  return found;
}

const onPage = event => picking && event.composedPath()[0] instanceof Node && !event.composedPath().includes(host);
const swallow = event => { if (onPage(event)) { event.preventDefault(); event.stopImmediatePropagation(); } };
for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) addEventListener(type, swallow, true);
addEventListener('pointermove', event => {
  if (!onPage(event)) return;
  const box = partAt(event).getBoundingClientRect();
  Object.assign(outline.style, { display: 'block', left: `${box.left - 2}px`, top: `${box.top - 2}px`, width: `${box.width + 4}px`, height: `${box.height + 4}px` });
}, true);
addEventListener('click', event => {
  if (!onPage(event)) return;
  swallow(event);
  const part = partAt(event);
  setPicking(false);
  filter(tokensFor(part));
  if (part.closest('.half, .run, .legend i[style]')) say('Project colors are set in Projects. These are the rest');
}, true);
addEventListener('keydown', event => { if (event.key === 'Escape' && picking) setPicking(false); }, true);

function filter(names) {
  for (const { row, token } of rows.values()) row.hidden = Boolean(names) && !names.has(token.name);
  for (const group of list.querySelectorAll('details')) {
    group.hidden = [...group.querySelectorAll('.row')].every(row => row.hidden);
    if (names) group.open = true;
  }
  allButton.hidden = !names;
  list.scrollTop = 0;
  if (names) say(`${names.size} ${names.size === 1 ? 'setting' : 'settings'} for that part`);
  else draw();
}

// ---- Helpers for things that are hard to catch ----

function playSlide() {
  const box = document.querySelector('#compare input');
  if (!box || document.getElementById('compare').hidden) return say('Add a comparison and open Cycles first', true);
  box.click();
}

// A real pop-up window blocks everything behind it, including this panel. Here they open without that.
HTMLDialogElement.prototype.showModal = function showBeside() {
  this.show();
  Object.assign(this.style, { position: 'fixed', inset: `0 ${WIDTH}px 0 0`, margin: 'auto', zIndex: 40, boxShadow: '0 0 0 100vmax #000a' });
};

hide(false);
filter(null);
show();
draw();
