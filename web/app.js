import { ranksOf } from './blocks.js';
import { readLook, sharpen } from './cell.js';
import { drawCycles, drawHours, drawLegend, drawWeeks, OUTSIDE } from './charts.js';
import { OUTSIDE_COLOR } from './colors.js';
import { addDays, clock, dayOf, lastDays } from './days.js';
import { el } from './dom.js';
import { agoText, tokenText } from './layout.js';
import { openExport, openImport, openNotice, openProjects, openRemove } from './panels.js';
import { makeZoom } from './zoom.js';

const $ = id => document.getElementById(id);
const REFRESH_MS = 60 * 1000;
const RANGES = [7, 14, 30];
const VIEWS = { Cycles: drawCycles, Hours: drawHours, Weeks: drawWeeks };

const state = { data: null, range: 30, view: 'Cycles', comparing: false, importing: false, unreachable: false };

// ---- What's under the pointer ----

const tips = new Map(); // key -> { read, zoom, hint }, remade on every draw
let shown = null; // the key of what's being read

// Says what a node has to say: `read(both)`, where `both` is whether two people are shown. A hint is
// small print that repeats across the chart: it shows on hover, but stays out of the tab order, where a
// hundred empty blocks would bury the real ones. With `zoom`, a click opens it.
function addTip(node, key, { read, zoom = () => null, hint = false }) {
  tips.set(key, { read, zoom, hint: typeof hint === 'function' ? hint : () => hint });
  node.dataset.tip = key;
}

const readNode = node => tips.get(node.dataset.tip).read(isComparing());
const opens = key => Boolean(tips.get(key)?.zoom(isComparing()));

// The same as the legend and the text beside the buttons say, in one sentence.
function speak({ when, what, parts = new Map(), hitAt, tokens }) {
  const names = state.drawn.view.groups.filter(({ id }) => parts.has(id)).map(({ id, name }) => `${name} ${parts.get(id)}`);
  return [`${when}. ${what}`, names.join(', '), hitAt && `Hit limit ${clock(hitAt)}`, tokens && tokenText(tokens)].filter(Boolean).join('. ');
}

// Gives everything that has something to say a place in the tab order and a name read aloud.
function nameTips() {
  for (const node of $('chart').querySelectorAll('[data-tip]')) {
    const key = node.dataset.tip;
    const read = readNode(node);
    node.classList.toggle('opens', opens(key));
    if (read && !tips.get(key).hint(isComparing())) {
      node.tabIndex = 0;
      node.setAttribute('role', opens(key) ? 'button' : 'img');
      node.setAttribute('aria-label', speak(read));
    } else {
      for (const name of ['tabindex', 'role', 'aria-label']) node.removeAttribute(name);
    }
  }
}

const nodeFor = key => [...$('chart').querySelectorAll('[data-tip]')].find(node => node.dataset.tip === key);

// Puts each group's part of the limit beside its name, and the rest beside the buttons.
function fillLegend({ when = '', what = '', parts, friend, hitAt } = {}) {
  $('readout').replaceChildren(el('span', '', null, when), el('b', '', null, what));
  const texts = new Map(parts);
  if (friend) texts.set('@friend', friend);
  if (hitAt) texts.set('@hit', clock(hitAt));
  for (const item of $('legend').querySelectorAll('[data-part]')) {
    const text = texts.get(item.dataset.part) ?? '';
    item.lastChild.textContent = text;
    item.classList.toggle('absent', Boolean(parts) && !text);
  }
}

// Reads a node out, and brings its day into focus.
function point(node) {
  if (node && node.dataset.tip === shown && node.classList.contains('on')) return;
  $('chart').querySelector('[data-tip].on')?.classList.remove('on');
  const read = node && readNode(node);
  shown = read ? node.dataset.tip : null;
  if (read) node.classList.add('on');
  fillLegend(read ?? {});
}
const areaOf = target => target?.closest?.('.stack, .track') ?? null;
function leave() {
  point(null);
  sharpen(null, $('chart'));
}

$('chart').addEventListener('pointermove', event => {
  point(event.target.closest('[data-tip]'));
  sharpen(areaOf(event.target), $('chart'));
});
$('chart').addEventListener('pointerleave', leave);
$('chart').addEventListener('focusin', event => {
  const node = event.target.closest('[data-tip]');
  if (!node?.matches(':focus-visible')) return;
  point(node);
  sharpen(areaOf(node), $('chart'));
});
$('chart').addEventListener('focusout', leave);
addEventListener('keydown', event => { if (event.key === 'Escape') leave(); });

const zoom = makeZoom($('zoom'), {
  speak,
  find(key) {
    const node = opens(key) && nodeFor(key);
    return node ? { node, read: readNode(node), draw: tips.get(key).zoom(isComparing()) } : null;
  },
  keys() {
    const seen = new Set(); // a cycle crossing 6am is in two rows of Hours
    return [...$('chart').querySelectorAll('.opens')].map(node => node.dataset.tip).sort()
      .filter(key => { const { when, what } = tips.get(key).read(isComparing()); const is = isComparing() ? key : when + what; return !seen.has(is) && seen.add(is); });
  },
});
function openAt(event) {
  const key = event.target.closest('[data-tip]')?.dataset.tip;
  if (!opens(key)) return;
  event.preventDefault();
  leave();
  zoom.open(key, event.type === 'keydown');
}
$('chart').addEventListener('click', openAt);
$('chart').addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') openAt(event); });

// ---- Drawing ----

const isComparing = () => state.comparing && state.view === 'Cycles' && Boolean(state.data?.friend);

// Slides the friend in or out. Only a class changes, so it can be turned back halfway.
function compare(on) {
  state.comparing = on;
  leave();
  $('chart').querySelector('.cycles')?.classList.toggle('comparing', isComparing());
  nameTips();
  drawControls();
}

// What sits around the chart and depends on whether two people are shown.
function drawControls() {
  const friend = state.data.friend;
  $('compare').hidden = !friend || state.view !== 'Cycles';
  $('compare').querySelector('span').textContent = friend ? `Compare with ${friend.label}` : '';
  addComparison.textContent = friend ? 'Replace comparison' : 'Add comparison';
  $('compare').firstElementChild.checked = state.comparing;
  remove.hidden = !isComparing();
  drawLegend($('legend'), state.drawn.view, state.drawn.used, isComparing());
}

function daysShown() {
  const now = Date.now();
  if (state.range !== 'All') return lastDays(state.range, now);
  const days = [];
  const today = dayOf(now);
  for (let day = dayOf(state.data.cycles[0].start); day <= today; day = addDays(day, 1)) days.push(day);
  return days;
}

function hasMoreThan30Days() {
  const [first] = state.data.cycles;
  return Boolean(first) && dayOf(first.start) < lastDays(30, Date.now())[0];
}

function drawButtons(parent, names, current, choose) {
  parent.replaceChildren(...names.map(([value, text]) => {
    const button = el('button', '', null, text);
    button.setAttribute('aria-pressed', value === current);
    button.addEventListener('click', () => { choose(value); draw({ moved: true }); });
    return button;
  }));
}

// `moved` means the person changed the view. Otherwise this is a refresh, and nothing they are
// looking at should jump: same scroll, same focus, same open card.
function draw({ moved = false } = {}) {
  if (!state.data) return;
  const { data } = state;
  const chart = $('chart');
  const keep = {
    scroll: moved ? null : chart.querySelector('.scroll')?.scrollLeft,
    focus: chart.contains(document.activeElement) ? document.activeElement.dataset.tip : null,
    button: document.activeElement?.closest('#range, #view') && document.activeElement.textContent,
    shown: moved ? null : shown,
  };

  const ranges = hasMoreThan30Days() ? [...RANGES, 'All'] : RANGES;
  drawButtons($('range'), ranges.map(range => [range, range === 'All' ? 'All' : `${range} days`]), state.range, range => { state.range = range; });
  drawButtons($('view'), Object.keys(VIEWS).map(view => [view, view]), state.view, view => { state.view = view; });
  $('range').hidden = state.view === 'Weeks';

  const groups = [...data.groups.groups, { id: OUTSIDE, name: 'Outside Claude Code', color: OUTSIDE_COLOR }];
  const groupOf = project => (project === OUTSIDE ? OUTSIDE : data.groups.projects[project] ?? 'general');
  const view = {
    days: daysShown(),
    cycles: data.cycles,
    weeks: data.weeks,
    plan: data.plan,
    friend: data.friend,
    comparing: isComparing(),
    recordedFrom: data.recordedFrom,
    groups,
    groupOf,
    ranks: ranksOf(data.cycles, groupOf),
    width: chart.clientWidth,
    look: readLook(),
    colors: Object.fromEntries(groups.map(({ id, color }) => [id, color])),
    tip: addTip,
  };
  chart.classList.add('still'); // a refresh while pointing at something shouldn't play it again
  tips.clear();
  shown = null;
  const box = el('div');
  const used = VIEWS[state.view](box, view);
  chart.replaceChildren(box);
  state.drawn = { view, used };
  nameTips();
  drawControls();

  const scroller = chart.querySelector('.scroll');
  if (scroller) scroller.scrollLeft = keep.scroll ?? scroller.scrollWidth;
  if (keep.focus) nodeFor(keep.focus)?.focus({ preventScroll: true });
  if (keep.button) [...document.querySelectorAll('#range button, #view button')].find(b => b.textContent === keep.button)?.focus({ preventScroll: true });
  const open = keep.shown && nodeFor(keep.shown);
  point(open || null);
  sharpen(areaOf(open), chart);
  zoom.refresh();
  void chart.offsetWidth;
  chart.classList.remove('still');
  drawStatus();
}

function drawStatus() {
  const status = state.data?.status;
  let text = 'No readings yet';
  let style = '';
  if (state.unreachable) [text, style] = ['Not running', 'failing'];
  else if (status?.state === 'failing') [text, style] = [status.message, 'failing'];
  else if (state.importing || state.data?.importing) text = 'Importing logs';
  else if (status?.message) [text, style] = [status.message, 'notice'];
  else if (status?.lastOkAt) text = `Last reading ${agoText(status.lastOkAt, Date.now())}`;
  $('status').textContent = text;
  $('status').className = style;
}

// ---- Data ----

async function ask(path, options) {
  const response = await fetch(path, options);
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.error);
  return answer;
}

// An open page asks every minute, and most of the time nothing is new.
let last = null;
async function refresh() {
  let key = last;
  try {
    const response = await fetch('/api/data');
    const text = await response.text();
    if (!response.ok) throw new Error(JSON.parse(text).error);
    key = dayOf(Date.now()) + text;
    if (key !== last) state.data = JSON.parse(text);
    state.unreachable = false;
  } catch (error) {
    console.warn('No data:', error.message);
    state.unreachable = true;
  }
  if (state.unreachable || key === last) drawStatus(); else draw();
  if (!state.unreachable) last = key;
}

// Blocks are laid out for the size they're drawn at.
let resizing = 0;
addEventListener('resize', () => {
  cancelAnimationFrame(resizing);
  resizing = requestAnimationFrame(() => draw());
});

async function importLogs() {
  const slow = setTimeout(() => { state.importing = true; drawStatus(); }, 400); // usually done sooner
  try { await ask('/api/import-logs', { method: 'POST' }); } catch { /* refresh says if it's not running */ }
  clearTimeout(slow);
  state.importing = false;
}

function addAction(text, run) {
  const button = el('button', '', $('actions'), text);
  button.addEventListener('click', () => { if (state.data) run(); });
  return button;
}

const send = (method, value) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });

addAction('Projects', () => openProjects(state.data, async groups => {
  await ask('/api/groups', send('PUT', groups));
  await refresh();
}));
addAction('Share yours', async () => {
  try { openExport(await ask('/api/export')); } catch (error) { openNotice('Share yours', error.message); }
});
const addComparison = addAction('Add comparison', () => openImport(state.data.friend, async friend => {
  await ask('/api/friend', send('PUT', friend));
  Object.assign(state, { view: 'Cycles', comparing: false });
  await refresh();
  requestAnimationFrame(() => compare(true)); // drawn first, so they slide in
}));
const remove = addAction('Remove', () => openRemove(state.data.friend, async () => {
  await ask('/api/friend', { method: 'DELETE' });
  state.comparing = false;
  await refresh();
}));
remove.hidden = true;
$('compare').firstElementChild.addEventListener('change', event => compare(event.target.checked));

await refresh();
await importLogs();
await refresh();
setInterval(refresh, REFRESH_MS);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
