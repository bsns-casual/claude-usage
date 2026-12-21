process.env.TZ = 'America/New_York';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { budgetFor, buildCycles, buildWeeks } from '../src/cycles.js';

const iso = (time, day = 16) => `2026-12-${day}T${time}:00.000Z`;
let count = 0;
// A message worth `weight` units: Opus 5.5 output costs 20 per million tokens.
const m = (time, weight = 4, project = 'garden', day) =>
  ({ id: `m${++count}`, t: iso(time, day), model: 'claude-opus-5-5', in: 0, cw5: 0, cw1: 0, cr: 0, out: weight * 50000, project });
const r = (time, percent, reset, day) =>
  ({ at: iso(time, day), ok: true, session: { percent, resetsAt: iso(reset, day) }, weekly: { percent: 18, resetsAt: '2026-12-18T04:00:00.000Z' } });
const hit = (time, reset) => ({ at: iso(time), kind: 'session', resetsAt: iso(reset) });
const now = iso('12:00', 20);
const build = ({ readings = [], messages = [], hits = [], plan = 'Pro' }) => buildCycles({ readings, messages, hits, plan, now });
const times = cycle => [cycle.start.slice(11, 16), cycle.end.slice(11, 16)];

test('starts at the first message, rounded down to 10 minutes', () => {
  const [cycle] = build({ messages: [m('14:07')] }).cycles;
  assert.deepEqual(times(cycle), ['14:00', '19:00']);
  assert.deepEqual([cycle.source, cycle.percent, cycle.hitAt, cycle.tokens], ['estimated', 10, null, 200000]);
});

test('a message after the end starts a new cycle', () => {
  const { cycles } = build({ messages: [m('14:07'), m('18:59'), m('19:00')] });
  assert.deepEqual(cycles.map(times), [['14:00', '19:00'], ['19:00', '00:00']]);
});

test('a limit hit fixes the start and is 100%', () => {
  const { cycles } = build({ messages: [m('18:34')], hits: [hit('21:00', '23:00')] });
  assert.equal(cycles.length, 1);
  assert.deepEqual([...times(cycles[0]), cycles[0].percent, cycles[0].source, cycles[0].hitAt], ['18:00', '23:00', 100, 'limit', iso('21:00')]);
});

test('an exact start cuts the cycle before it short', () => {
  const { cycles } = build({ messages: [m('14:07'), m('18:34')], hits: [hit('21:00', '23:00')] });
  assert.deepEqual(cycles.map(times), [['14:00', '18:00'], ['18:00', '23:00']]);
});

test('a leftover of 10 minutes or less joins the exact cycle', () => {
  const joined = build({ messages: [m('00:24'), m('01:00')], hits: [hit('04:00', '05:30')] }).cycles;
  assert.deepEqual(joined.map(times), [['00:30', '05:30']]);
  assert.equal(joined[0].tokens, 400000);
  assert.equal(joined[0].slots[0], 'garden');
  const apart = build({ messages: [m('00:19'), m('01:00')], hits: [hit('04:00', '05:30')] }).cycles;
  assert.deepEqual(apart.map(times), [['00:10', '00:30'], ['00:30', '05:30']]);
});

test('a recorded cycle uses the real percentage', () => {
  const [cycle] = build({ messages: [m('14:07')], readings: [r('14:20', 12, '18:50')] }).cycles;
  assert.deepEqual([...times(cycle), cycle.percent, cycle.source], ['13:50', '18:50', 12, 'recorded']);
});

test('a recorded cycle with a limit hit is 100%', () => {
  const { cycles } = build({ messages: [m('14:07')], readings: [r('16:00', 93, '19:00')], hits: [hit('16:05', '19:00')] });
  assert.equal(cycles.length, 1);
  assert.deepEqual([cycles[0].percent, cycles[0].source, cycles[0].hitAt], [100, 'recorded', iso('16:05')]);
});

test('an estimate may pass 100', () => assert.equal(build({ messages: [m('14:07', 52)] }).cycles[0].percent, 130));

const sum = shares => Object.values(shares).reduce((a, b) => a + b, 0);

test('shares add up to 1', () => {
  const [cycle] = build({ messages: [m('14:07', 6), m('14:30', 3, 'kitchen'), m('15:00', 1, 'notes')] }).cycles;
  assert.deepEqual(cycle.shares, { 'garden': 0.6, 'kitchen': 0.3, 'notes': 0.1 });
});

test('a rise with no messages is outside Claude Code', () => {
  const [cycle] = build({
    messages: [m('14:05', 3), m('14:15', 1, 'kitchen')],
    readings: [r('14:10', 10, '19:00'), r('14:20', 30, '19:00'), r('14:30', 40, '19:00')],
  }).cycles;
  assert.equal(cycle.shares['@outside'], 0.25);
  assert.equal(cycle.shares.garden, 0.75 * 0.75);
  assert.equal(sum(cycle.shares), 1);
});

test('a message up to 2 minutes before the last reading still explains a rise', () => {
  const share = time => build({
    messages: [m('14:05'), m(time)], readings: [r('14:10', 10, '19:00'), r('14:20', 40, '19:00')],
  }).cycles[0].shares['@outside'];
  assert.equal(share('14:09'), undefined);
  assert.equal(share('14:07'), 0.75);
});

test('use before the first reading of a cycle is explained by the messages before it', () => {
  const [cycle] = build({ messages: [m('14:05')], readings: [r('16:31', 26, '19:00')] }).cycles;
  assert.deepEqual(cycle.shares, { garden: 1 });
});

test('a recorded cycle with no messages is all outside', () => {
  const [cycle] = build({ readings: [r('14:10', 10, '19:00')] }).cycles;
  assert.deepEqual([cycle.shares, cycle.tokens], [{ '@outside': 1 }, 0]);
  assert.ok(cycle.slots.every(slot => slot === null));
});

test('slots hold the project with the most weight in each 15 minutes', () => {
  const [cycle] = build({ messages: [m('14:00', 1), m('14:05', 2, 'kitchen'), m('14:14', 2), m('14:15', 1, 'notes'), m('18:59', 1)] }).cycles;
  assert.equal(cycle.slots.length, 20);
  assert.deepEqual([cycle.slots[0], cycle.slots[1], cycle.slots[2], cycle.slots[19]], ['garden', 'notes', null, 'garden']);
});

test('recording starts on the day of the first good reading', () => {
  assert.equal(build({ messages: [m('14:00')] }).recordedFrom, null);
  assert.equal(build({ readings: [{ at: iso('09:00', 15), ok: false, reason: 'timeout' }, r('10:00', 5, '14:00', 17)] }).recordedFrom, '2026-12-16');
});

test('cycles come out oldest first', () => {
  const starts = build({ messages: [m('02:00'), m('12:00'), m('20:00', 1, 'x', 17)], hits: [hit('09:00', '11:00')] }).cycles.map(c => c.start);
  assert.deepEqual([...starts].sort(), starts);
});

test('budget: Pro is 40, every other plan 200', () => {
  assert.deepEqual(['Pro', 'Max', 'Ultra', null].map(plan => budgetFor(plan, [], now).value), [40, 200, 200, 200]);
  assert.equal(build({ messages: [m('14:00', 20)], plan: 'Max' }).cycles[0].percent, 10);
});

const recorded = (weight, percent, more) => ({ source: 'recorded', end: iso('19:00'), percent, weight, shares: { a: 1 }, ...more });

test('budget: needs five good cycles, then takes the middle one', () => {
  const four = [recorded(10, 50), recorded(9, 30), recorded(17, 50), recorded(20, 50)]; // 20, 30, 34, 40
  assert.deepEqual(budgetFor('Pro', four, now), { value: 40, corrected: false });
  assert.deepEqual(budgetFor('Pro', [...four, recorded(50, 50)], now), { value: 34, corrected: true });
});

test('budget: ignores cycles that cannot be trusted', () => {
  const four = [recorded(10, 50), recorded(9, 30), recorded(17, 50), recorded(20, 50)];
  for (const odd of [
    recorded(50, 50, { source: 'limit' }), recorded(50, 20), recorded(50, 50, { end: iso('19:00', 21) }),
    recorded(50, 50, { shares: { 'a': 0.9, '@outside': 0.1 } }), recorded(0, 50),
  ]) assert.equal(budgetFor('Pro', [...four, odd], now).corrected, false);
});

test('budget: ignores cycles during a 2x offer and cycles with a reset', () => {
  const four = [recorded(10, 50), recorded(9, 30), recorded(17, 50), recorded(20, 50)];
  const later = iso('12:00', 30);
  const holiday = { start: iso('14:00', 25), end: iso('19:00', 25) };
  const partly = { start: iso('15:10', 21), end: iso('20:10', 21) };
  for (const more of [holiday, partly, { resetAt: iso('15:00') }]) {
    assert.equal(budgetFor('Pro', [...four, recorded(50, 50, more)], later).corrected, false);
  }
});

test('an estimate during a 2x offer counts use at half', () => {
  const [before, during] = build({ messages: [m('10:00', 4, 'garden', 21), m('20:00', 4, 'garden', 21)] }).cycles;
  assert.deepEqual([before.percent, during.percent], [10, 5]);
});

test('an estimate that a 2x offer began in counts only the later use at half', () =>
  assert.equal(build({ messages: [m('18:00', 4, 'garden', 21), m('19:30', 4, 'garden', 21)] }).cycles[0].percent, 15));

test('use after a reset still belongs to the projects that used it', () => {
  const [cycle] = build({
    messages: [m('14:05', 3), m('14:25', 1, 'kitchen')],
    readings: [r('14:10', 60, '19:00'), r('14:20', 0, '19:00'), r('14:30', 20, '19:00')],
  }).cycles;
  assert.equal(cycle.percent, 80);
  assert.deepEqual(cycle.shares, { garden: 0.75, kitchen: 0.25 });
  assert.deepEqual([cycle.since, cycle.resetAt], [20, iso('14:20')]);
});

test('use outside Claude Code is still seen after a reset', () => {
  const [cycle] = build({
    messages: [m('14:05')],
    readings: [r('14:10', 60, '19:00'), r('14:20', 0, '19:00'), r('14:30', 20, '19:00')],
  }).cycles;
  assert.equal(cycle.shares['@outside'], 0.25);
});

test('a limit hit and then a reset is more than 100%', () => {
  const [cycle] = build({
    messages: [m('14:05')], hits: [hit('14:12', '19:00')],
    readings: [r('14:10', 100, '19:00'), r('14:20', 0, '19:00'), r('14:30', 20, '19:00')],
  }).cycles;
  assert.deepEqual([cycle.percent, cycle.hitAt], [120, iso('14:12')]);
});

test('a corrected budget redraws past estimates', () => {
  const days = [11, 12, 13, 14, 15];
  const { cycles, budget } = build({
    messages: [m('14:00', 10, 'a', 10), ...days.map(day => m('14:05', 10, 'a', day))],
    readings: days.map(day => r('14:10', 50, '19:00', day)),
  });
  assert.deepEqual(budget, { value: 20, corrected: true });
  assert.deepEqual([cycles[0].source, cycles[0].percent], ['estimated', 50]);
});

const reading = (at, percent, resetsAt) => ({ at, ok: true, session: null, weekly: { percent, resetsAt } });
const thisWeek = reading('2026-12-17T15:00:00.000Z', 18, '2026-12-18T04:00:00.000Z');

test('weeks step back from the first recorded one to the first message', () => {
  const weeks = buildWeeks({ readings: [thisWeek], messages: [{ t: '2026-12-01T00:00:00.000Z' }], hits: [] });
  assert.deepEqual(weeks, [
    { start: '2026-11-27T04:00:00.000Z', end: '2026-12-04T04:00:00.000Z', percent: null, source: null },
    { start: '2026-12-04T04:00:00.000Z', end: '2026-12-11T04:00:00.000Z', percent: null, source: null },
    { start: '2026-12-11T04:00:00.000Z', end: '2026-12-18T04:00:00.000Z', percent: 18, since: 18, resetAt: null, source: 'recorded' },
  ]);
});

test('a week with a weekly hit is 100%', () => {
  const weeks = buildWeeks({
    readings: [thisWeek], messages: [{ t: '2026-12-01T00:00:00.000Z' }],
    hits: [{ at: '2026-12-02T10:00:00.000Z', kind: 'weekly', resetsAt: '2026-12-04T04:00:00.000Z' }],
  });
  assert.deepEqual(weeks.map(w => [w.percent, w.source]), [[100, 'limit'], [null, null], [18, 'recorded']]);
});

test('a week with a weekly hit and then a reset is more than 100%', () => {
  const at = (time, percent) => reading(`2026-12-17T${time}:00.000Z`, percent, '2026-12-18T04:00:00.000Z');
  const [week] = buildWeeks({
    readings: [at('15:00', 100), at('15:10', 0), at('15:20', 7)], messages: [],
    hits: [{ at: '2026-12-17T15:00:00.000Z', kind: 'weekly', resetsAt: '2026-12-18T04:00:00.000Z' }],
  });
  assert.deepEqual([week.percent, week.source], [107, 'limit']);
});

test('a week with no readings in between is kept as a gap', () => {
  const older = reading('2026-12-02T15:00:00.000Z', 30, '2026-12-04T04:00:00.000Z');
  assert.deepEqual(buildWeeks({ readings: [older, thisWeek], messages: [], hits: [] }).map(w => w.percent), [30, null, 18]);
});

test('with no readings there are no weeks', () =>
  assert.deepEqual(buildWeeks({ readings: [], messages: [m('14:00')], hits: [] }), []));

test('a year of recording still builds quickly', () => {
  const readings = [];
  for (let n = 0; n < 365 * 3; n++) {
    const start = Date.parse('2026-01-01T00:00:00.000Z') + n * 8 * 3600e3;
    for (let i = 1; i < 30; i++) {
      readings.push({ at: new Date(start + i * 600e3).toISOString(), ok: true, weekly: null,
        session: { percent: i, resetsAt: new Date(start + 5 * 3600e3).toISOString() } });
    }
  }
  const messages = readings.map((reading, i) => ({ ...m('00:00', 1), id: `y${i}`, t: reading.at }));
  const began = performance.now();
  assert.equal(build({ readings, messages }).cycles.length, 365 * 3);
  const took = performance.now() - began;
  assert.ok(took < 2000, `took ${Math.round(took)} ms`);
});
