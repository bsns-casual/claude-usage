import { drawCycles, drawHours, drawLegend, drawWeeks, el, OUTSIDE } from './charts.js';
import { OUTSIDE_COLOR } from './colors.js';
import { addDays, dayOf, lastDays } from './days.js';
import { agoText } from './layout.js';
import { openExport, openImport, openNotice, openProjects, openRemove } from './panels.js';

const $ = id => document.getElementById(id);
const REFRESH_MS = 60 * 1000;
const RANGES = [7, 14, 30];
const VIEWS = { Cycles: drawCycles, Hours: drawHours, Weeks: drawWeeks };

const state = { data: null, range: 30, view: 'Cycles', comparing: false, importing: false, unreachable: false };

// ---- Hover card ----

const tips = new Map(); // key -> { lines, hint }, remade on every draw
let shown = null; // the key of the open card

// Gives a node its hover card. `lines` and `hint` can each be a function of whether two people are
// shown. A hint is small print that repeats across the chart: it shows on hover, but stays out of the
// tab order, where a hundred empty blocks would bury the real ones.
function addTip(node, key, lines, { hint = false } = {}) {
  const ask = value => (typeof value === 'function' ? value : () => value);
  tips.set(key, { lines: ask(lines), hint: ask(hint) });
  node.dataset.tip = key;
}

const linesFor = node => tips.get(node.dataset.tip).lines(isComparing());

// Gives every block that has something to say a place in the tab order and a name read aloud.
function nameTips() {
  for (const node of $('chart').querySelectorAll('[data-tip]')) {
    const lines = linesFor(node);
    if (lines && !tips.get(node.dataset.tip).hint(isComparing())) {
      node.tabIndex = 0;
      node.setAttribute('role', 'img');
      node.setAttribute('aria-label', lines.map(line => line.text).join('. '));
    } else {
      for (const name of ['tabindex', 'role', 'aria-label']) node.removeAttribute(name);
    }
  }
}

const nodeFor = key => [...document.querySelectorAll('[data-tip]')].find(node => node.dataset.tip === key);

function showTip(node, x, y) {
  hideTip();
  const lines = linesFor(node);
  if (!lines) return;
  shown = node.dataset.tip;
  node.classList.add('on');
  const card = $('tip');
  card.replaceChildren(...lines.map(line => el('div', line.quiet ? 'quiet' : '', null, line.text)));
  card.hidden = false;
  card.style.left = `${Math.max(10, Math.min(x + 14, document.documentElement.clientWidth - card.offsetWidth - 10))}px`;
  const above = y - card.offsetHeight - 12;
  card.style.top = `${above >= 8 ? above : Math.min(y + 18, innerHeight - card.offsetHeight - 8)}px`;
}

function hideTip() {
  document.querySelector('[data-tip].on')?.classList.remove('on');
  shown = null;
  $('tip').hidden = true;
}

$('chart').addEventListener('pointermove', event => {
  const node = event.target.closest('[data-tip]');
  if (node) showTip(node, event.clientX, event.clientY); else hideTip();
});
$('chart').addEventListener('pointerleave', hideTip);
$('chart').addEventListener('focusin', event => {
  const node = event.target.closest('[data-tip]');
  if (!node?.matches(':focus-visible')) return;
  const box = node.getBoundingClientRect();
  showTip(node, box.right - 14, box.top + 12);
});
$('chart').addEventListener('focusout', hideTip);
addEventListener('keydown', event => { if (event.key === 'Escape') hideTip(); });
addEventListener('scroll', hideTip, { passive: true });

// ---- Drawing ----

const isComparing = () => state.comparing && state.view === 'Cycles' && Boolean(state.data?.friend);

// Slides the friend in or out. Only a class changes, so it can be turned back halfway.
function compare(on) {
  state.comparing = on;
  hideTip();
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
    left: $('tip').style.left,
    top: $('tip').style.top,
  };

  const ranges = hasMoreThan30Days() ? [...RANGES, 'All'] : RANGES;
  drawButtons($('range'), ranges.map(range => [range, range === 'All' ? 'All' : `${range} days`]), state.range, range => { state.range = range; });
  drawButtons($('view'), Object.keys(VIEWS).map(view => [view, view]), state.view, view => { state.view = view; });
  $('range').hidden = state.view === 'Weeks';

  const groups = [...data.groups.groups, { id: OUTSIDE, name: 'Outside Claude Code', color: OUTSIDE_COLOR }];
  const view = {
    days: daysShown(),
    cycles: data.cycles,
    weeks: data.weeks,
    plan: data.plan,
    friend: data.friend,
    comparing: isComparing(),
    recordedFrom: data.recordedFrom,
    groups,
    groupOf: project => (project === OUTSIDE ? OUTSIDE : data.groups.projects[project] ?? 'general'),
    colors: Object.fromEntries(groups.map(({ id, color }) => [id, color])),
    tip: addTip,
  };
  hideTip();
  tips.clear();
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
  if (open) {
    showTip(open, 0, 0);
    Object.assign($('tip').style, { left: keep.left, top: keep.top });
  }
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

async function refresh() {
  try {
    state.data = await ask('/api/data');
    state.unreachable = false;
  } catch (error) {
    console.warn('No data:', error.message);
    state.unreachable = true;
  }
  if (state.unreachable) drawStatus(); else draw();
}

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
