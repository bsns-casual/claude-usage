import { dayOf } from '../web/days.js';
import { promoIn, timesAt } from '../web/promos.js';
import { weigh } from './prices.js';
import { CYCLE_MS, WEEK_MS, recordedCycles, recordedWeeks, roundReset, splitAtResets } from './readings.js';

const MINUTE = 60 * 1000;
const SLOTS = 20;
const SLOT_MS = CYCLE_MS / SLOTS;
export const OUTSIDE = '@outside';

// Price-weighted units that fill one cycle. From limit hits in the logs, December 2026.
const PRO_BUDGET = 40;
const MAX_BUDGET = 5 * PRO_BUDGET;

const ms = time => new Date(time).getTime();
const iso = time => new Date(time).toISOString();
const floor10 = time => Math.floor(time / (10 * MINUTE)) * 10 * MINUTE;
const tokensIn = m => m.in + m.cw5 + m.cw1 + m.cr + m.out;

// Once enough cycles have both a real percentage and full logs, they say what the budget is. Not those
// during an offer, when a cycle holds more than usual, nor those that were reset partway.
export function budgetFor(plan, cycles, now) {
  const implied = cycles
    .filter(c => c.source === 'recorded' && ms(c.end) <= ms(now) && c.percent > 20 && c.weight > 0 && !c.shares[OUTSIDE])
    .filter(c => !c.resetAt && !promoIn(c.start, c.end))
    .map(c => c.weight / (c.percent / 100))
    .sort((a, b) => a - b);
  if (implied.length < 5) return { value: plan === 'Pro' ? PRO_BUDGET : MAX_BUDGET, corrected: false };
  const middle = implied.length / 2;
  const value = Number.isInteger(middle) ? (implied[middle - 1] + implied[middle]) / 2 : implied[Math.floor(middle)];
  return { value, corrected: true };
}

// Cycles whose start is known: from a reading, or from a "hit your limit" message.
function exactCycles(readings, hits) {
  const byEnd = new Map();
  for (const cycle of recordedCycles(readings)) {
    byEnd.set(cycle.end, { ...cycle, start: ms(cycle.start), end: ms(cycle.end), source: 'recorded', hitAt: null });
  }
  for (const hit of hits) {
    if (hit.kind !== 'session') continue;
    const end = roundReset(hit.resetsAt);
    const known = byEnd.get(end) ?? { start: ms(end) - CYCLE_MS, end: ms(end), source: 'limit' };
    byEnd.set(end, { ...known, percent: Math.max(100, known.percent ?? 0), hitAt: hit.at });
  }
  return [...byEnd.values()].map(cycle => ({ ...cycle, messages: [] })).sort((a, b) => a.start - b.start);
}

// Puts each message in a cycle, making estimated cycles where no exact one covers it.
function assign(messages, exact) {
  const estimated = [];
  let next = 0; // first exact cycle that isn't over yet
  let current = null;
  for (const message of messages) {
    const t = ms(message.t);
    while (next < exact.length && exact[next].end <= t) next++;
    const ahead = exact[next];
    if (ahead && t >= ahead.start) { ahead.messages.push(message); continue; }
    if (!current || t >= current.end) {
      const start = floor10(t);
      if (ahead && ahead.start - start <= 10 * MINUTE) { ahead.messages.push(message); continue; }
      const end = Math.min(start + CYCLE_MS, ahead?.start ?? Infinity);
      current = { start, end, percent: null, source: 'estimated', hitAt: null, messages: [] };
      estimated.push(current);
    }
    current.messages.push(message);
  }
  return [...exact, ...estimated].sort((a, b) => a.start - b.start);
}

// The part of a recorded cycle that rose while nothing was logged, as a share of the whole.
function outsideShare(cycle, readingsByEnd) {
  if (!cycle.messages.length) return 1;
  if (cycle.source !== 'recorded') return 0;
  const times = cycle.messages.map(message => ms(message.t));
  let from = -Infinity; // messages that joined this cycle can sit just before its start
  let outside = 0;
  const rows = (readingsByEnd.get(iso(cycle.end)) ?? []).map(({ at, session }) => ({ at: ms(at), percent: session.percent }));
  for (const part of splitAtResets(rows)) {
    let top = 0;
    for (const { at, percent } of part) {
      const rise = percent - top;
      if (rise > 0) {
        // A long answer can be logged just before one reading and counted only in the next.
        if (!times.some(t => t > from - 2 * MINUTE && t <= at)) outside += rise;
        top = percent;
      }
      from = at;
    }
  }
  return outside / cycle.percent;
}

function weightByProject(messages) {
  const weights = new Map();
  for (const message of messages) {
    const project = message.project ?? 'unknown';
    weights.set(project, (weights.get(project) ?? 0) + weigh(message));
  }
  return [...weights];
}

function sharesOf(cycle, readingsByEnd) {
  const weights = weightByProject(cycle.messages);
  const outside = cycle.weight > 0 ? outsideShare(cycle, readingsByEnd) : 1;
  const shares = {};
  if (outside < 1) {
    for (const [project, weight] of weights) {
      if (weight > 0) shares[project] = weight / cycle.weight * (1 - outside);
    }
  }
  if (outside > 0) shares[OUTSIDE] = outside;
  return shares;
}

function slotsOf(cycle) {
  const groups = Array.from({ length: SLOTS }, () => []);
  for (const message of cycle.messages) {
    const slot = Math.floor((ms(message.t) - cycle.start) / SLOT_MS);
    groups[Math.min(Math.max(slot, 0), SLOTS - 1)].push(message);
  }
  return groups.map(messages => {
    const [top] = weightByProject(messages).sort((a, b) => b[1] - a[1]);
    return top?.[0] ?? null;
  });
}

export function buildCycles({ readings, messages, hits, plan, now = Date.now() }) {
  const cycles = assign(messages, exactCycles(readings, hits));
  const inCycles = readings.filter(reading => reading.ok && reading.session);
  const readingsByEnd = Map.groupBy(inCycles, reading => roundReset(reading.session.resetsAt));
  for (const cycle of cycles) {
    cycle.weight = cycle.messages.reduce((total, message) => total + weigh(message), 0);
    cycle.counted = cycle.messages.reduce((total, message) => total + weigh(message) / timesAt(message.t), 0);
    cycle.shares = sharesOf(cycle, readingsByEnd);
  }
  const budget = budgetFor(plan, cycles, now);
  const firstGood = readings.find(reading => reading.ok);
  return {
    cycles: cycles.map(cycle => ({
      start: iso(cycle.start),
      end: iso(cycle.end),
      percent: cycle.percent ?? cycle.counted / budget.value * 100,
      since: cycle.since ?? null,
      resetAt: cycle.resetAt ?? null,
      source: cycle.source,
      hitAt: cycle.hitAt,
      tokens: cycle.messages.reduce((total, message) => total + tokensIn(message), 0),
      shares: cycle.shares,
      slots: slotsOf(cycle),
    })),
    budget,
    recordedFrom: firstGood ? dayOf(firstGood.at) : null,
  };
}

// The weekly reset falls at a fixed time, so one real reset time dates every week before it.
export function buildWeeks({ readings, messages, hits }) {
  const weeks = [];
  let bound = null;
  const addBlank = floor => {
    const start = Math.max(bound - WEEK_MS, floor);
    weeks.unshift({ start: iso(start), end: iso(bound), percent: null, source: null });
    bound = start;
  };
  for (const week of recordedWeeks(readings).reverse()) {
    while (bound !== null && bound > ms(week.end)) addBlank(ms(week.end));
    weeks.unshift({ ...week, source: 'recorded' });
    bound = ms(week.start);
  }
  const first = messages.length ? ms(messages[0].t) : Infinity;
  while (bound !== null && first < bound) addBlank(-Infinity);
  for (const hit of hits) {
    if (hit.kind !== 'weekly') continue;
    const week = weeks.find(({ start, end }) => ms(hit.at) >= ms(start) && ms(hit.at) < ms(end));
    if (week) Object.assign(week, { percent: Math.max(100, week.percent ?? 0), source: 'limit' });
  }
  return weeks;
}
