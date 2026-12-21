// Where pills go. No drawing here, so it can be tested without a browser.
import { clock, DAY_STARTS_AT, dayOf } from './days.js';
import { promoText, shortDate } from './promos.js';

const QUARTER = 15 * 60 * 1000;
const MINUTES_A_DAY = 24 * 60;

// The colors of one block of pills, from the bottom up. Groups not in `order` come last.
export function pills(cycle, groupOf, count, order = []) {
  const empty = Array(count).fill(null);
  if (!cycle || !(cycle.percent > 0)) return empty;
  const fill = Math.min(count, Math.max(1, Math.round(cycle.percent / 100 * count)));
  const shares = new Map(order.map(group => [group, 0]));
  for (const [project, share] of Object.entries(cycle.shares)) {
    const group = groupOf(project);
    shares.set(group, (shares.get(group) ?? 0) + share);
  }
  const rows = [...shares].map(([group, share]) => {
    const exact = share * fill;
    return { group, count: Math.floor(exact), rest: exact % 1 };
  });
  let spare = fill - rows.reduce((total, row) => total + row.count, 0);
  for (const row of [...rows].sort((a, b) => b.rest - a.rest)) {
    if (spare-- > 0) row.count++;
  }
  const lit = rows.flatMap(row => Array(row.count).fill(row.group));
  return [...lit, ...empty].slice(0, count);
}

export function percentText({ percent }) {
  const whole = Math.round(percent);
  if (whole > 100) return '100%+';
  return whole === 0 && percent > 0 ? '<1%' : `${whole}%`;
}

// 'limit' is exact too: Claude said the limit was hit. A source of null means nobody can say.
export function sourceText({ percent, source }) {
  const word = source === 'estimated' ? ' estimated' : source ? ' recorded' : '';
  return percentText({ percent }) + word;
}

// What else there is to know about a cycle or week, to follow its percentage.
export function noteText({ start, end, resetAt }) {
  const long = Date.parse(end) - Date.parse(start) > MINUTES_A_DAY * 60 * 1000;
  const reset = resetAt && (long ? `reset ${shortDate(resetAt)}` : `reset at ${clock(resetAt)}`);
  return [promoText({ start, end }), reset].filter(Boolean).map(text => `, ${text}`).join('');
}

// Recording can miss a cycle, so an estimate can fall on a day marked as recorded.
export function seemsRecorded({ start, source }, recordedFrom) {
  return source === 'estimated' && recordedFrom !== null && dayOf(start) >= recordedFrom;
}

// The cycles in a shared file. It only says when recording began, so anything since then may be either.
export function friendCycles({ recorded_from: recordedFrom, days }) {
  return Object.entries(days).flatMap(([day, list]) => list.map(percent => ({
    day, percent, source: recordedFrom === null || day < recordedFrom ? 'estimated' : null,
  })));
}

// A time's row, and how far along that row it falls, in percent. Goes by the clock on the wall.
export function place(time) {
  const date = new Date(time);
  const minutes = (date.getHours() - DAY_STARTS_AT + 24) % 24 * 60 + date.getMinutes() + date.getSeconds() / 60;
  return { day: dayOf(time), left: minutes / MINUTES_A_DAY * 100 };
}

// One pill for each 15 minutes of a cycle. A pill crossing 6am stops at the end of its row.
export function hourPills(cycle) {
  const start = Date.parse(cycle.start);
  const end = Date.parse(cycle.end);
  return cycle.slots.map((slot, i) => ({ slot, time: start + i * QUARTER }))
    .filter(({ time }) => time < end)
    .map(({ slot, time }) => {
      const { day, left } = place(time);
      return { day, left, width: Math.min(15 / MINUTES_A_DAY * 100, 100 - left), slot };
    });
}

export function agoText(time, now) {
  const minutes = Math.floor((now - Date.parse(time)) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)}h ago`;
  return `${Math.floor(minutes / 60 / 24)}d ago`;
}

export function tokenText(tokens) {
  if (tokens < 1000) return `${tokens} tokens`;
  if (tokens < 999500) return `${Math.round(tokens / 1000)}K tokens`;
  return `${(tokens / 1e6).toFixed(1)}M tokens`;
}

// The shared file, laid out so a person can read it before sending: one day to a line.
export function exportText({ days, ...rest }) {
  const fields = Object.entries(rest).map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)}`);
  const lines = Object.entries(days).map(([day, list]) => `    ${JSON.stringify(day)}: [${list.join(', ')}]`);
  const body = lines.length ? `{\n${lines.join(',\n')}\n  }` : '{}';
  return `{\n${[...fields, `  "days": ${body}`].join(',\n')}\n}\n`;
}

// Two people side by side: the first cycle of the day beside the first, and so on. A shared file has
// no clock times, so order is all there is to go by.
export function pairByDay(mine, theirs) {
  const pairs = new Map();
  const add = (side, list) => {
    for (const [day, cycles] of Map.groupBy(list, cycle => cycle.day)) {
      const here = pairs.get(day) ?? [];
      cycles.forEach((cycle, i) => { here[i] = { mine: null, theirs: null, ...here[i], [side]: cycle }; });
      pairs.set(day, here);
    }
  };
  add('mine', mine);
  add('theirs', theirs);
  return pairs;
}
