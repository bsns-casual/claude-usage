import { groupTexts, partsOf } from './blocks.js';
import { drawCell, plain } from './cell.js';
import { clock, dayStart, daySpan } from './days.js';
import { el } from './dom.js';
import { friendCycles, hourPills, noteText, pairByDay, percentText, place, seemsRecorded, sourceText } from './layout.js';
import { promoRuns } from './promos.js';

const BLOCKS = 4;
export const OUTSIDE = '@outside';

const weekday = day => dayStart(day).toLocaleDateString('en-US', { weekday: 'short' });
const month = day => dayStart(day).toLocaleDateString('en-US', { month: 'short' });
const date = day => Number(day.slice(-2));
const dayText = day => `${weekday(day)} ${date(day)} ${month(day)}`;

// ---- What each part of a chart says ----
// { when, what } go beside the buttons. For a cycle, `parts` holds each group's part of the limit, which
// goes in the legend, along with when the limit was hit and the friend's percentage.

function readCycle(cycle, { groupOf }) {
  return {
    when: `${dayText(place(cycle.start).day)}, ${clock(cycle.start)} to ${clock(cycle.end)}`,
    what: sourceText(cycle) + noteText(cycle), parts: groupTexts(cycle, groupOf), hitAt: cycle.hitAt, tokens: cycle.tokens,
  };
}

// The same for two people. Either may have no cycle there.
function readPair(day, { mine, theirs }, { groupOf, friend }) {
  const said = (name, cycle) => (cycle ? `${name} ${sourceText(cycle)}` : `${name}: no cycle`);
  return {
    when: dayText(day), what: `${said('You', mine)}, ${said(friend.label, theirs)}`,
    parts: mine ? groupTexts(mine, groupOf) : new Map(), friend: theirs && percentText(theirs), tokens: mine?.tokens,
  };
}

const ABOUT = {
  Estimated: "Worked out from Claude Code's logs, for cycles before recording began. Can be well off.",
  Recorded: 'Read from Claude every 10 minutes.',
};
const readDay = day => ({ when: dayText(day), what: 'Cycles that started between 6am and 6am the next day' });

// Before recording began, only Claude Code's logs can tell, and they don't hold chat.
const readEmpty = (day, recordedFrom) => ({
  when: dayText(day), what: recordedFrom && day >= recordedFrom ? 'No activity' : 'No Claude Code activity',
});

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

// The short labels under the columns. Long ranges name the month where it changes.
function dateLabel(day, i, count) {
  if (count <= 14) return `${weekday(day)}\n${date(day)}`;
  return i === 0 || date(day) === 1 ? `${date(day)}\n${month(day)}` : `${date(day)}`;
}

// How wide a column comes out, to lay blocks out for.
const columnWidth = ({ width, look }, count, least) => Math.max(least, (width - look.gap * (count - 1)) / count);

// Draws one person's half of a cycle. `zoom` is as in drawCell.
function drawMine(parent, cycle, view, size, zoom) {
  return drawCell(parent, { parts: partsOf(cycle, view), percent: cycle?.percent, colors: view.colors, size, look: view.look, zoom });
}
function drawTheirs(parent, cycle, { look, friend }, size, zoom) {
  const parts = cycle ? plain(cycle.percent, percentText(cycle), zoom && friend.label) : [];
  return drawCell(parent, { parts, percent: cycle?.percent, colors: { all: look.friend }, size, look, zoom });
}

// `view` holds { days, cycles, groupOf, groups, ranks, colors, recordedFrom, width, look, tip }.
// `tip(node, key, { read, zoom, hint })` says what a node has to say: `read(both)` gives it, where `both` is
// whether two people are shown, `zoom(both)` draws its cycle large, and a hint is small print. Each draw
// returns what it used, for the legend. Estimates that fall on a day marked as recorded are faded, since
// nothing else there would give them away.

// One column per day, with at least four blocks. `drawBlock(block, day, n)` fills each one.
function drawColumns(parent, days, tip, blocksOn, drawBlock) {
  const chart = el('div', 'cycles', parent);
  chart.style.gridTemplateColumns = `repeat(${days.length}, minmax(14px, 1fr))`;
  days.forEach((day, i) => {
    const column = el('div', '', chart);
    const stack = el('div', 'stack', column);
    for (let n = 0; n < Math.max(BLOCKS, blocksOn(day)); n++) drawBlock(el('div', 'block', stack), day, n);
    tip(el('div', 'date axis', column, dateLabel(day, i, days.length)), `date ${day}`, { read: () => readDay(day), hint: true });
  });
  return chart;
}

// The line under the dates that marks where recording began. Not drawn once every day shown has been
// recorded, since there is nothing left to tell apart.
function drawSource(chart, { days, recordedFrom, tip }, column) {
  const before = recordedFrom ? days.filter(day => day < recordedFrom).length : days.length;
  const after = days.length - before;
  if (!before) return;
  const add = (className, word, short, from, span) => {
    const label = el('div', `source axis ${className}`, chart);
    const tight = span * column < 64; // too narrow for the whole word
    if (tight) label.classList.add('tight');
    el('span', '', label, tight ? short : word);
    label.style.gridColumn = `${from} / span ${span}`;
    tip(label, word, { read: both => (both ? null : { when: word, what: ABOUT[word] }) }); // hidden while comparing
  };
  add('', 'Estimated', 'Est.', 1, before);
  if (after) add('recorded', 'Recorded', 'Rec.', before + 1, after);
}

// The line under the days or weeks when Claude's limits were larger than usual.
function drawPromos(chart, spans, tip, column) {
  for (const { from, count, text, short, about } of promoRuns(spans)) {
    const label = el('div', 'promo axis', chart);
    el('span', '', label, count * column < 64 ? short : text);
    label.style.gridColumn = `${from + 1} / span ${count}`;
    tip(label, `promo ${from}`, { read: () => ({ when: text, what: about }) });
  }
}

// Four blocks a day. With a friend's file, their half of every block is always there, just outside its
// right edge. Adding the class "comparing" slides it in, which is all the switch does, so nothing is
// redrawn and your own groups keep their colors.
export function drawCycles(parent, view) {
  const { days, groupOf, recordedFrom, friend, comparing, look, tip } = view;
  const used = { groups: new Set(), hit: false, faded: false };
  const pairs = pairByDay(
    view.cycles.map(cycle => ({ ...cycle, day: place(cycle.start).day })),
    friend ? friendCycles(friend.data) : [],
  );
  const size = { w: columnWidth(view, days.length, 14), h: look.height };
  const chart = drawColumns(el('div', 'scroll', parent), days, tip, day => pairs.get(day)?.length ?? 0, (block, day, n) => {
    const pair = pairs.get(day)?.[n] ?? { mine: null, theirs: null };
    const { mine, theirs } = pair;
    const left = el('div', 'half mine', block);
    drawMine(left, mine, view, size);
    if (mine) for (const group of groupTexts(mine, groupOf).keys()) used.groups.add(group);
    if (mine && seemsRecorded(mine, recordedFrom)) {
      left.classList.add('faded');
      used.faded = true;
    }
    if (mine?.hitAt) {
      cross(left, 'cross');
      used.hit = true;
    }
    if (friend) {
      drawTheirs(el('div', 'half theirs', block), theirs, view, { ...size, w: size.w / 2 });
      // A fifth block only they need takes no room until they're shown.
      if (n >= BLOCKS && !mine) block.classList.add('extra');
    }
    const shown = both => Boolean(mine || (both && theirs));
    tip(block, `${day} ${n}`, {
      read: both => (!shown(both) ? readEmpty(day, recordedFrom) : both ? readPair(day, pair, view) : readCycle(mine, view)),
      hint: both => !shown(both),
      zoom: both => shown(both) && ((picture, zoom) => {
        const large = both ? { ...zoom, w: zoom.w / 2 } : zoom;
        const unlabeled = drawMine(el('div', 'half mine', picture), mine, view, size, large);
        return both ? [...unlabeled, ...drawTheirs(el('div', 'half theirs', picture), theirs, view, size, large)] : unlabeled;
      }),
    });
  });
  chart.classList.toggle('comparing', comparing);
  drawSource(chart, view, size.w + look.gap);
  drawPromos(chart, days.map(daySpan), tip, size.w + look.gap);
  return used;
}

// One row per day, newest first, with a pill for every 15 minutes. They're smeared together until the
// row is pointed at.
export function drawHours(parent, view) {
  const { days, cycles, groupOf, colors, recordedFrom, look, tip } = view;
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
      tip(el('div', 'rule axis', chart, 'Estimated'), 'Estimated', { read: () => ({ when: 'Estimated', what: ABOUT.Estimated }) });
      ruled = true;
    }
    const label = el('div', `axis ${recorded ? 'recorded' : ''}`, chart, `${weekday(day)} ${date(day)}`);
    const [promo] = promoRuns([daySpan(day)]);
    if (promo) el('span', 'times', label, promo.short);
    tip(label, `date ${day}`, { read: () => (promo ? { when: `${dayText(day)}, ${promo.text}`, what: promo.about } : readDay(day)), hint: true });
    const track = el('div', 'track', chart);
    for (let i = 0; i < 8; i++) el('div', 'grid', track).style.left = `${i * 12.5}%`;
    tracks.set(day, track);
    const percents = el('div', `percents axis ${recorded ? 'recorded' : ''}`, chart);
    (byDay.get(day) ?? []).forEach((cycle, i) => {
      if (i) percents.append(' · ');
      el('span', seemsRecorded(cycle, recordedFrom) ? 'faded' : '', percents, percentText(cycle));
    });
  }

  const size = { w: look.height * 1.86, h: look.height };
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
      const smear = el('div', 'smear', run);
      for (const one of list) {
        if (one.slot === null) continue;
        const group = groupOf(one.slot);
        const pill = el('div', 'pill', smear);
        pill.style.background = colors[group];
        pill.style.left = `${(one.left - left) / width * 100}%`;
        pill.style.width = `calc(${one.width / width * 100}% - var(--hour-gap))`;
        used.groups.add(group);
      }
      tip(run, `${cycle.start} ${part++}`, {
        read: () => readCycle(cycle, view),
        zoom: () => (picture, zoom) => drawMine(el('div', 'half mine', picture), cycle, view, size, zoom),
      });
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
export function drawWeeks(parent, view) {
  const { weeks, look, tip } = view;
  const used = { groups: new Set(), hit: false };
  if (!weeks.length) el('p', 'axis', parent, 'No readings yet');
  const chart = el('div', 'cycles weeks', el('div', 'scroll', parent));
  chart.style.gridTemplateColumns = `repeat(${weeks.length}, minmax(26px, 1fr))`;
  const size = { w: columnWidth(view, weeks.length, 26), h: look.height * BLOCKS + look.gap * (BLOCKS - 1) };
  let lastMonth = null;
  for (const week of weeks) {
    const { day } = place(week.start);
    const hit = week.source === 'limit';
    const value = week.percent === null ? '' : percentText(week);
    const column = el('div', '', chart);
    el('div', 'value axis', column, value);
    const block = el('div', 'block', el('div', 'stack', column));
    const half = el('div', 'half mine', block);
    drawCell(half, { parts: plain(week.percent, value), percent: week.percent, colors: { all: look.week }, size, look });
    if (hit) cross(half, 'cross');
    used.hit ||= hit;
    tip(block, week.start, {
      read: () => ({ when: `${dayText(day)} to ${dayText(place(week.end).day)}`, what: (value ? `${value} recorded${hit ? ', hit limit' : ''}` : 'No reading') + noteText(week) }),
    });
    el('div', 'date axis', column, month(day) === lastMonth ? `${date(day)}` : `${date(day)}\n${month(day)}`);
    lastMonth = month(day);
  }
  drawPromos(chart, weeks, tip, size.w + look.gap);
  return used;
}

// Every name that can have a number beside it keeps room for one, so that nothing moves.
export function drawLegend(parent, { groups, colors, plan, friend }, used, comparing) {
  parent.replaceChildren();
  const add = (mark, text, part) => {
    const item = el('span', '', parent);
    if (typeof mark === 'string') el('i', mark, item); else mark(item);
    item.append(text);
    if (!part) return item;
    item.dataset.part = part;
    el('b', '', item);
    return item;
  };
  for (const { id, name } of groups) {
    if (!used.groups.has(id)) continue;
    const item = add(id === OUTSIDE ? 'hollow' : '', name, id);
    if (id !== OUTSIDE) item.firstChild.style.background = colors[id];
  }
  if (used.faded) add('faded', 'Estimated');
  if (comparing) {
    add('friend', `${friend.label}, ${friend.data.plan}`, '@friend');
    if ([plan, friend.data.plan].sort().join() === 'Max,Pro') el('span', '', parent, 'Max is 5x Pro');
  }
  // Limit marks are hidden while comparing: a shared file doesn't hold them, and marking only yours
  // would suggest that they never hit one.
  if (used.hit && !comparing) add(item => cross(item, ''), 'Hit limit', '@hit');
}
