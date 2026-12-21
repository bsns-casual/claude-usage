import { clock, dayOf, dayStart, lastDays } from '../web/days.js';
import { agoText, percentText, pills, place } from '../web/layout.js';
import { promoNow } from '../web/promos.js';
import { OUTSIDE_COLOR } from '../web/colors.js';
import { oklab } from '../web/haze.js';
import { OUTSIDE } from './cycles.js';

const LABEL = 8; // "Thu 17" and a gap
const PERCENT = 6; // "~100%+"
const GAP = 2;
const DAYS = 7;
const QUIET = '90';
const RED = '#ff5f57';

const part = (time, options) => new Date(time).toLocaleDateString('en-US', options);
const weekday = time => part(time, { weekday: 'short' });
const calendarDay = time => new Date(time).toDateString();
// Names come from folders and from other people. Anything that isn't text could drive the terminal.
// eslint-disable-next-line no-control-regex
const clean = text => text.replace(/[\x00-\x1f\x7f-\x9f]/g, '');

function rgb(hex) {
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
}

// The 256-color set: six levels of each of red, green and blue, unevenly spaced, then 24 grays.
const LEVELS = [0, 95, 135, 175, 215, 255];
const hex = parts => `#${parts.map(value => value.toString(16).padStart(2, '0')).join('')}`;
const SET = [
  ...LEVELS.flatMap(r => LEVELS.flatMap(g => LEVELS.map(b => hex([r, g, b])))),
  ...Array.from({ length: 24 }, (_, i) => hex(Array(3).fill(8 + 10 * i))),
].map((color, i) => ({ code: 16 + i, lab: oklab(color) }));
const closest = new Map(); // color -> code, since there are only ever a few
function codeFor(color) {
  if (!closest.has(color)) {
    const wanted = oklab(color);
    const far = ({ lab }) => Math.hypot(...lab.map((value, i) => value - wanted[i])); // by eye, not by number
    closest.set(color, SET.reduce((best, one) => (far(one) < far(best) ? one : best)).code);
  }
  return closest.get(color);
}

// `color` is 'full', '256' for terminals that only know those, or false.
function makePaint(color) {
  return (text, style) => {
    if (!color || !text) return text;
    if (!style.startsWith('#')) return `\x1b[${style}m${text}\x1b[0m`;
    const code = color === 'full' ? `38;2;${rgb(style).join(';')}` : `38;5;${codeFor(style)}`;
    return `\x1b[${code}m${text}\x1b[0m`;
  };
}

// Counts characters, not bytes. Only for text with no color in it yet.
const size = text => [...text].length;

// What `claude-usage show` prints: the current cycle, the week, and the last seven days.
export function render(data, { now, width = 80, height = Infinity, color = false }) {
  const paint = makePaint(color);
  const groups = [...data.groups.groups, { id: OUTSIDE, name: 'Outside Claude Code', color: OUTSIDE_COLOR }];
  const colors = Object.fromEntries(groups.map(group => [group.id, group.color]));
  const order = groups.map(group => group.id);
  const groupOf = project => (project === OUTSIDE ? OUTSIDE : data.groups.projects[project] ?? 'general');
  const used = { groups: new Set(), estimated: false, hit: false };

  // Neighboring pills of one color are painted together. Empty ones are hollow, so a bar reads
  // without color too.
  function bar(list, style) {
    const runs = [];
    for (const group of list) {
      if (runs.at(-1)?.group === group) runs.at(-1).count++;
      else runs.push({ group, count: 1 });
    }
    return runs.map(({ group, count }) => (group === null ? paint('▯'.repeat(count), QUIET) : paint('▮'.repeat(count), style(group)))).join('');
  }
  function cycleBar(cycle, count) {
    const list = pills(cycle, groupOf, count, order);
    for (const group of list) if (group) used.groups.add(group);
    return bar(list, group => colors[group]);
  }
  function percent(cycle) {
    const guess = cycle.source === 'estimated';
    used.estimated ||= guess;
    const text = `${guess ? '~' : ''}${percentText(cycle)}`;
    return ' '.repeat(Math.max(0, PERCENT - size(text))) + (guess ? paint(text, QUIET) : text);
  }

  const summary = width >= LABEL + 10 + PERCENT + 22 ? 10 : 5;
  // After an early reset, Claude shows only what was used since. So do these two lines.
  const live = one => one && { ...one, percent: one.since ?? one.percent };
  const current = live(data.cycles.at(-1));
  const resets = end => `resets ${calendarDay(end) === calendarDay(now) ? '' : `${weekday(end)} `}${clock(end)}`;
  const top = [];
  if (current && Date.parse(current.end) > now.getTime()) {
    top.push(`${'Cycle'.padEnd(LABEL)}${cycleBar(current, summary)} ${percent(current)}   ${paint(resets(current.end), QUIET)}`);
  } else {
    top.push(`${'Cycle'.padEnd(LABEL)}${paint('none running', QUIET)}`);
  }
  const week = live(data.weeks.at(-1));
  if (week && week.percent !== null && Date.parse(week.end) > now.getTime()) {
    const lit = pills({ percent: week.percent, shares: { all: 1 } }, () => 'all', summary);
    top.push(`${'Week'.padEnd(LABEL)}${bar(lit, () => '#338ced')} ${percent(week)}   ${paint(resets(week.end), QUIET)}`);
  }

  const offer = promoNow(now);
  if (offer) top.push(paint(offer, QUIET));

  const byDay = Map.groupBy(data.cycles, cycle => place(cycle.start).day);
  const days = lastDays(DAYS, now).reverse();
  const most = Math.max(1, ...days.map(day => byDay.get(day)?.length ?? 0));
  const cell = count => (count ? count + 1 : 0) + PERCENT + 2; // the last two are for the limit mark
  const count = [10, 5, 0].find(one => LABEL + most * cell(one) + (most - 1) * (one ? GAP : 0) <= width) ?? 0;
  const dayLine = day => {
    const cells = (byDay.get(day) ?? []).map(cycle => {
      used.hit ||= Boolean(cycle.hitAt);
      const mark = cycle.hitAt ? ` ${paint('✕', RED)}` : '  ';
      return `${count ? `${cycleBar(cycle, count)} ` : ''}${percent(cycle)}${mark}`;
    });
    return `${`${weekday(dayStart(day))} ${Number(day.slice(-2))}`.padEnd(LABEL)}${cells.join(count ? ' '.repeat(GAP) : '')}`.trimEnd();
  };

  // Explains only what was drawn, so the days have to be drawn first.
  const legend = () => {
    const items = groups.filter(({ id }) => used.groups.has(id))
      .map(({ id, name }) => ({ mark: paint('●', colors[id]), text: clean(name) }));
    if (used.estimated) items.push({ mark: '~', text: 'estimated' });
    if (used.hit) items.push({ mark: paint('✕', RED), text: 'hit limit' });
    const wrapped = [[]];
    let room = width;
    for (const { mark, text } of items) {
      const needs = 2 + size(text) + 3;
      if (room < needs - 3 && wrapped.at(-1).length) { wrapped.push([]); room = width; }
      wrapped.at(-1).push(`${mark} ${paint(text, QUIET)}`);
      room -= needs;
    }
    return wrapped.filter(one => one.length).map(one => one.join('   '));
  };
  const around = 5 + top.length; // title, status and three blank lines
  const lines = days.map(dayLine);
  const key = legend();
  const rows = lines.slice(0, Math.max(1, height - around - key.length));

  const { state, message, lastOkAt } = data.status;
  let status = paint(lastOkAt ? `Last reading ${agoText(lastOkAt, now.getTime())}` : 'No readings yet', QUIET);
  if (message) status = state === 'failing' ? paint(message, RED) : message;

  const today = dayOf(now);
  const date = `${weekday(dayStart(today))} ${Number(today.slice(-2))} ${part(dayStart(today), { month: 'short' })}`;
  const across = Math.min(width, Math.max(46, LABEL + most * cell(count) + (most - 1) * (count ? GAP : 0) - 2));
  const title = `Claude Usage${' '.repeat(Math.max(2, across - 12 - size(date)))}${paint(date, QUIET)}`;
  return [title, '', ...top, '', ...rows, '', ...key, status].join('\n');
}
