import { dayStart } from './days.js';
import { friendCycles, hourPills, pairByDay, percentText, pills, place, seemsRecorded, sourceText, tokenText, weekPills } from './layout.js';

const PILLS = 10;
const BLOCKS = 4;
const OUTSIDE = '@outside';
const SINGLE = '#338ced'; // where there's nothing to tell apart

export function el(tag, className, parent, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  parent?.append(node);
  return node;
}

const weekday = day => dayStart(day).toLocaleDateString('en-US', { weekday: 'short' });
const month = day => dayStart(day).toLocaleDateString('en-US', { month: 'short' });
const date = day => Number(day.slice(-2));

// 6pm, 2:50am
function clock(time) {
  const at = new Date(time);
  const minutes = at.getMinutes() ? `:${String(at.getMinutes()).padStart(2, '0')}` : '';
  return `${at.getHours() % 12 || 12}${minutes}${at.getHours() < 12 ? 'am' : 'pm'}`;
}

const dayText = day => `${weekday(day)} ${date(day)} ${month(day)}`;

// "Games 45%, General 55%"
function splitText(cycle, { groupOf, groups }) {
  const shares = new Map();
  for (const [project, share] of Object.entries(cycle.shares)) {
    shares.set(groupOf(project), (shares.get(groupOf(project)) ?? 0) + share);
  }
  return groups.filter(({ id }) => shares.get(id) >= 0.01)
    .map(({ id, name }) => `${name} ${Math.round(shares.get(id) * 100)}%`.replaceAll(' ', '\u00a0')).join(', ');
}

// What the hover card says about a cycle. Quiet lines are drawn dimmer.
function describe(cycle, view) {
  const split = splitText(cycle, view);
  return [
    { text: `${dayText(place(cycle.start).day)}, ${clock(cycle.start)} to ${clock(cycle.end)}` },
    { text: sourceText(cycle) },
    ...(cycle.hitAt ? [{ text: `Hit limit ${clock(cycle.hitAt)}` }] : []),
    ...(split ? [{ text: split, quiet: true }] : []),
    ...(cycle.tokens ? [{ text: tokenText(cycle.tokens), quiet: true }] : []),
  ];
}

// The same for two people. Either may have no cycle there.
function describePair(day, { mine, theirs }, view) {
  const line = (name, cycle) => ({ text: `${name}: ${cycle ? sourceText(cycle) : 'no cycle'}`, quiet: !cycle });
  const split = mine ? splitText(mine, view) : '';
  return [
    { text: dayText(day) },
    line('You', mine),
    ...(split ? [{ text: split, quiet: true }] : []),
    line(view.friend.label, theirs),
  ];
}

const ABOUT = {
  Estimated: "Worked out from Claude Code's logs, for cycles before recording began. Can be well off.",
  Recorded: 'Read from Claude every 10 minutes.',
};
const explain = word => [{ text: word }, { text: ABOUT[word], quiet: true }];

const describeDay = day => [
  { text: dayText(day) },
  { text: 'Cycles that started between 6am and 6am the next day', quiet: true },
];

// Before recording began, only Claude Code's logs can tell, and they don't hold chat.
const describeEmpty = (day, recordedFrom) => [
  { text: 'Empty cycle' },
  { text: recordedFrom && day >= recordedFrom ? 'No activity' : 'No Claude Code activity', quiet: true },
];

// The limit mark: a thick red cross with a dark edge, so it reads on any color.
function cross(parent, className) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('class', `x ${className}`);
  for (const name of ['edge', 'mark']) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M3 3l6 6M9 3l-6 6');
    path.setAttribute('class', name);
    svg.append(path);
  }
  parent.append(svg);
  return svg;
}

function cyclesByDay(cycles) {
  return Map.groupBy(cycles, cycle => place(cycle.start).day);
}

function pill(parent, color) {
  const node = el('div', 'pill', parent);
  if (color) node.style.background = color;
  return node;
}

// The short labels under the columns. Long ranges name the month where it changes.
function dateLabel(day, i, count) {
  if (count <= 14) return `${weekday(day)}\n${date(day)}`;
  return i === 0 || date(day) === 1 ? `${date(day)}\n${month(day)}` : `${date(day)}`;
}

// `view` holds { days, cycles, groupOf, groups, colors, recordedFrom, tip }. `tip(node, key, lines)`
// gives a node its hover card. Each draw returns what it used, for the legend. Estimates that fall on
// a day marked as recorded are faded, since nothing else there would give them away.

// One column per day, with at least four blocks. `drawBlock(block, day, n)` fills each one.
function drawColumns(parent, days, tip, blocksOn, drawBlock) {
  const chart = el('div', 'cycles', parent);
  chart.style.gridTemplateColumns = `repeat(${days.length}, minmax(14px, 1fr))`;
  days.forEach((day, i) => {
    const column = el('div', '', chart);
    const stack = el('div', 'stack', column);
    for (let n = 0; n < Math.max(BLOCKS, blocksOn(day)); n++) drawBlock(el('div', 'block', stack), day, n);
    tip(el('div', 'date axis', column, dateLabel(day, i, days.length)), `date ${day}`, describeDay(day), { hint: true });
  });
  return chart;
}

// The line under the dates that marks where recording began. Not drawn once every day shown has been
// recorded, since there is nothing left to tell apart.
function drawSource(chart, days, recordedFrom, tip) {
  const before = recordedFrom ? days.filter(day => day < recordedFrom).length : days.length;
  const after = days.length - before;
  if (!before) return;
  const add = (className, word, short, from, span) => {
    const label = el('div', `source axis ${className}`, chart);
    const tight = span / days.length < 0.1; // too narrow for the whole word
    if (tight) label.classList.add('tight');
    el('span', '', label, tight ? short : word);
    label.style.gridColumn = `${from} / span ${span}`;
    tip(label, word, both => (both ? null : explain(word))); // hidden while comparing
  };
  add('', 'Estimated', 'Est.', 1, before);
  if (after) add('recorded', 'Recorded', 'Rec.', before + 1, after);
}

// Four blocks of ten pills a day. With a friend's file, their half of every block is always there,
// just outside its right edge. Adding the class "comparing" slides it in, which is all the switch
// does, so nothing is redrawn and your own pills keep their colors.
export function drawCycles(parent, view) {
  const { days, groupOf, groups, colors, recordedFrom, friend, comparing, tip } = view;
  const used = { groups: new Set(), hit: false, faded: false };
  const order = groups.map(group => group.id);
  const pairs = pairByDay(
    view.cycles.map(cycle => ({ ...cycle, day: place(cycle.start).day })),
    friend ? friendCycles(friend.data) : [],
  );
  const chart = drawColumns(el('div', 'scroll', parent), days, tip, day => pairs.get(day)?.length ?? 0, (block, day, n) => {
    const pair = pairs.get(day)?.[n] ?? { mine: null, theirs: null };
    const { mine, theirs } = pair;
    const left = el('div', 'half mine', block);
    for (const group of pills(mine, groupOf, PILLS, order)) {
      pill(left, colors[group]);
      if (group) used.groups.add(group);
    }
    if (mine && seemsRecorded(mine, recordedFrom)) {
      left.classList.add('faded');
      used.faded = true;
    }
    if (mine?.hitAt) {
      cross(left, 'cross');
      used.hit = true;
    }
    if (friend) {
      const right = el('div', 'half theirs', block);
      const lit = pills(theirs && { percent: theirs.percent, shares: { all: 1 } }, () => 'all', PILLS);
      for (const one of lit) pill(right).classList.toggle('friend', one !== null);
      // A fifth block only they need takes no room until they're shown.
      if (n >= BLOCKS && !mine) block.classList.add('extra');
    }
    tip(block, `${day} ${n}`, both => {
      if (both && (mine || theirs)) return describePair(day, pair, view);
      return mine ? describe(mine, view) : describeEmpty(day, recordedFrom);
    }, { hint: both => !mine && !(both && theirs) });
  });
  chart.classList.toggle('comparing', comparing);
  drawSource(chart, days, recordedFrom, tip);
  return used;
}

// One row per day, newest first, with a pill for every 15 minutes.
export function drawHours(parent, view) {
  const { days, cycles, groupOf, colors, recordedFrom, tip } = view;
  const used = { groups: new Set(), hit: false, faded: false };
  const chart = el('div', 'hours', el('div', 'scroll', parent));
  el('div', '', chart);
  const hours = el('div', 'clock axis', chart);
  ['6am', '9am', '12pm', '3pm', '6pm', '9pm', '12am', '3am'].forEach((text, i) => {
    el('span', '', hours, text).style.left = `${i * 12.5}%`;
  });
  el('div', '', chart);

  const byDay = cyclesByDay(cycles);
  const tracks = new Map();
  let ruled = false;
  for (const day of days.toReversed()) {
    const recorded = recordedFrom !== null && day >= recordedFrom;
    if (!recorded && !ruled) {
      tip(el('div', 'rule axis', chart, 'Estimated'), 'Estimated', explain('Estimated'));
      ruled = true;
    }
    const label = el('div', `axis ${recorded ? 'recorded' : ''}`, chart, `${weekday(day)} ${date(day)}`);
    tip(label, `date ${day}`, describeDay(day), { hint: true });
    const track = el('div', 'track', chart);
    for (let i = 0; i < 8; i++) el('div', 'grid', track).style.left = `${i * 12.5}%`;
    tracks.set(day, track);
    const percents = el('div', `percents axis ${recorded ? 'recorded' : ''}`, chart);
    (byDay.get(day) ?? []).forEach((cycle, i) => {
      if (i) percents.append(' · ');
      el('span', seemsRecorded(cycle, recordedFrom) ? 'faded' : '', percents, percentText(cycle));
    });
  }

  for (const cycle of cycles) {
    let part = 0; // a cycle crossing 6am is drawn in two rows
    for (const [day, list] of Map.groupBy(hourPills(cycle), one => one.day)) {
      const track = tracks.get(day);
      if (!track) continue;
      const left = Math.min(...list.map(one => one.left));
      const width = Math.max(...list.map(one => one.left + one.width)) - left;
      const faded = seemsRecorded(cycle, recordedFrom);
      const run = el('div', faded ? 'run faded' : 'run', track);
      used.faded ||= faded;
      run.style.left = `${left}%`;
      run.style.width = `${width}%`;
      for (const one of list) {
        const group = one.slot === null ? null : groupOf(one.slot);
        const node = pill(run, colors[group]);
        node.style.left = `${(one.left - left) / width * 100}%`;
        node.style.width = `calc(${one.width / width * 100}% - 2px)`;
        if (group) used.groups.add(group);
      }
      tip(run, `${cycle.start} ${part++}`, describe(cycle, view));
    }
    if (!cycle.hitAt) continue;
    const { day, left } = place(cycle.hitAt);
    if (!tracks.has(day)) continue;
    cross(tracks.get(day), 'hit').style.left = `${left}%`;
    used.hit = true;
  }
  return used;
}

// One column per 7-day limit period. Every week there is, whatever the range.
export function drawWeeks(parent, { weeks, tip }) {
  const used = { groups: new Set(), hit: false };
  if (!weeks.length) el('p', 'axis', parent, 'No readings yet');
  const chart = el('div', 'cycles', el('div', 'scroll', parent));
  chart.style.gridTemplateColumns = `repeat(${weeks.length}, minmax(26px, 1fr))`;
  let lastMonth = null;
  for (const week of weeks) {
    const { day } = place(week.start);
    const hit = week.source === 'limit';
    const value = week.percent === null ? '' : percentText(week);
    const column = el('div', '', chart);
    el('div', 'value axis', column, value);
    const block = el('div', 'block', el('div', 'stack', column));
    const pills = el('div', 'half mine', block);
    for (const lit of weekPills(week)) pill(pills, lit && SINGLE);
    if (hit) cross(pills, 'cross');
    used.hit ||= hit;
    const ends = place(week.end).day;
    tip(block, week.start, [
      { text: `${weekday(day)} ${date(day)} ${month(day)} to ${weekday(ends)} ${date(ends)} ${month(ends)}` },
      { text: value ? `${value} recorded` : 'No reading' },
      ...(hit ? [{ text: 'Hit limit' }] : []),
    ]);
    el('div', 'date axis', column, month(day) === lastMonth ? `${date(day)}` : `${date(day)}\n${month(day)}`);
    lastMonth = month(day);
  }
  return used;
}

export function drawLegend(parent, { groups, colors, plan, friend }, used, comparing) {
  parent.replaceChildren();
  const add = (className, text, color) => {
    const item = el('span', '', parent);
    const mark = el('i', className, item);
    if (color) mark.style.background = color;
    item.append(text);
  };
  for (const { id, name } of groups) if (used.groups.has(id)) add('', name, colors[id]);
  if (used.faded) add('faded', 'Estimated', '#fff');
  if (comparing) {
    add('friend', `${friend.label}, ${friend.data.plan}`);
    if ([plan, friend.data.plan].sort().join() === 'Max,Pro') el('span', '', parent, 'Max is 5x Pro');
  }
  // Limit marks are hidden while comparing: a shared file doesn't hold them, and marking only yours
  // would suggest that they never hit one.
  if (used.hit && !comparing) {
    const item = el('span', '', parent);
    cross(item, '');
    item.append('Hit limit');
  }
}

export { OUTSIDE };
