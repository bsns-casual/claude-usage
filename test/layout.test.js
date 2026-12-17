process.env.TZ = 'America/New_York';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agoText, exportText, friendCycles, hourPills, pairByDay, percentText, pills, place, seemsRecorded, sourceText, tokenText, weekPills } from '../web/layout.js';

const HOUR = 60 * 60 * 1000;
const cycle = (percent, shares = { a: 1 }) => ({ percent, shares });
const same = project => project;
const filled = list => list.filter(group => group !== null).length;

test('fills to the nearest pill', () => {
  const list = pills(cycle(43), same, 10);
  assert.equal(list.length, 10);
  assert.deepEqual(list, ['a', 'a', 'a', 'a', null, null, null, null, null, null]);
});

test('any use shows at least one pill', () => assert.equal(filled(pills(cycle(2), same, 10)), 1));

test('0% shows no pill', () => assert.equal(filled(pills(cycle(0), same, 10)), 0));

test('over 100 fills all and no more', () => assert.equal(pills(cycle(146), same, 10).length, 10));

test('group pills add up to the fill', () => {
  assert.deepEqual(pills(cycle(100, { a: 0.5, b: 0.3, c: 0.2 }), same, 10).join(''), 'aaaaabbbcc');
  assert.equal(filled(pills(cycle(70, { a: 1 / 3, b: 1 / 3, c: 1 / 3 }), same, 10)), 7);
});

test('projects in one group are drawn together, in the order given', () => {
  const groupOf = project => ({ p1: 'x', p2: 'y', p3: 'x' })[project];
  const list = pills(cycle(100, { p1: 0.3, p2: 0.4, p3: 0.3 }), groupOf, 10, ['y', 'x']);
  assert.equal(list.join(''), 'yyyyxxxxxx');
});

test('no cycle is ten empty pills', () => assert.equal(filled(pills(null, same, 10)), 0));

test('text', () => assert.deepEqual([43, 100, 146, 100.3, 18.6, 0.2].map(p => percentText({ percent: p })),
  ['43%', '100%', '100%+', '100%', '19%', '<1%']));

const run = (start, hours = 5) => ({
  start: new Date(start).toISOString(),
  end: new Date(Date.parse(start) + hours * HOUR).toISOString(),
  slots: Array.from({ length: 20 }, (_, i) => (i % 2 ? 'a' : null)),
});
const byDay = list => Object.entries(Object.groupBy(list, pill => pill.day)).map(([day, group]) => [day, group.length]);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test('places a time by the clock, from 6am', () => {
  assert.deepEqual(place('2026-12-16T06:00:00-05:00'), { day: '2026-12-16', left: 0 });
  assert.deepEqual(place('2026-12-16T18:00:00-05:00'), { day: '2026-12-16', left: 50 });
  assert.deepEqual(place('2026-12-17T00:00:00-05:00'), { day: '2026-12-16', left: 75 });
});

test('a late cycle stays in its row', () =>
  assert.deepEqual(byDay(hourPills(run('2026-12-16T23:20:00-05:00'))), [['2026-12-16', 20]]));

test('a cycle crossing 6am continues on the next row', () => {
  const list = hourPills(run('2026-12-17T02:50:00-05:00'));
  assert.deepEqual(byDay(list), [['2026-12-16', 13], ['2026-12-17', 7]]);
  near(list[12].left + list[12].width, 100); // the 5:50 pill stops at 6am
});

test('a pill is 15 minutes wide and keeps its slot', () => {
  const [first, second] = hourPills(run('2026-12-16T12:00:00-05:00'));
  near(first.left, 25);
  near(first.width, 100 / 96);
  assert.deepEqual([first.slot, second.slot], [null, 'a']);
});

test('a cycle cut short has fewer pills', () =>
  assert.equal(hourPills(run('2026-12-16T12:00:00-05:00', 2)).length, 8));

test('clock changes keep every pill inside its row', () => {
  for (const start of ['2026-10-31T22:00:00-04:00', '2026-11-01T00:30:00-04:00', '2026-11-01T04:00:00-05:00',
    '2027-03-13T22:00:00-05:00', '2027-03-14T00:30:00-05:00', '2027-03-14T04:00:00-04:00']) {
    const list = hourPills(run(start));
    assert.equal(list.length, 20);
    for (const { left, width } of list) assert.ok(left >= 0 && width > 0 && left + width <= 100 + 1e-9, `${start}: ${left} ${width}`);
  }
});

test('time since a reading', () => {
  const now = Date.parse('2026-12-17T12:00:00Z');
  const since = minutes => agoText(new Date(now - minutes * 60000).toISOString(), now);
  assert.deepEqual([0.5, 4, 59.9, 60, 23 * 60, 49 * 60].map(since), ['just now', '4m ago', '59m ago', '1h ago', '23h ago', '2d ago']);
});

test('token counts', () =>
  assert.deepEqual([640, 8200, 640000, 999900, 31240000, 1204000000].map(tokenText),
    ['640 tokens', '8K tokens', '640K tokens', '1.0M tokens', '31.2M tokens', '1204.0M tokens']));

test('a week is twenty pills, filled to its percentage', () => {
  const count = percent => weekPills({ percent }).filter(Boolean).length;
  assert.equal(weekPills({ percent: 18 }).length, 20);
  assert.deepEqual([18, 100, null, 0, 1].map(count), [4, 20, 0, 0, 1]);
  assert.deepEqual(weekPills({ percent: 18 }).slice(0, 5), [true, true, true, true, false]);
});

test('the export is shown one day to a line, and means the same', () => {
  const data = { version: 1, plan: 'Pro', recorded_from: '2026-12-17', days: { '2026-12-15': [51, 100], '2026-12-16': [19] } };
  const text = exportText(data);
  assert.deepEqual(JSON.parse(text), data);
  assert.ok(text.includes('\n    "2026-12-15": [51, 100],\n    "2026-12-16": [19]\n'));
  assert.deepEqual(JSON.parse(exportText({ ...data, days: {} })).days, {});
});

test('a shared file is never called recorded: it cannot say which cycles were', () => {
  const list = friendCycles({ recorded_from: '2026-12-17', days: { '2026-12-16': [19], '2026-12-17': [25, 40] } });
  assert.deepEqual(list.map(c => [c.day, c.percent, sourceText(c)]),
    [['2026-12-16', 19, '19% estimated'], ['2026-12-17', 25, '25%'], ['2026-12-17', 40, '40%']]);
  assert.deepEqual(friendCycles({ recorded_from: null, days: { '2026-12-16': [19] } }).map(sourceText), ['19% estimated']);
});

test('says where a percentage came from', () =>
  assert.deepEqual(['recorded', 'limit', 'estimated'].map(source => sourceText({ percent: 43, source })),
    ['43% recorded', '43% recorded', '43% estimated']));

test('an estimate on a recorded day needs marking, and nothing else does', () => {
  const on = (start, source) => seemsRecorded({ start, source }, '2026-12-17');
  assert.equal(on('2026-12-17T14:00:00-05:00', 'estimated'), true);
  assert.equal(on('2026-12-17T14:00:00-05:00', 'recorded'), false);
  assert.equal(on('2026-12-16T14:00:00-05:00', 'estimated'), false);
  assert.equal(seemsRecorded({ start: '2026-12-17T14:00:00-05:00', source: 'estimated' }, null), false);
});

test('two people pair up by day, then by order within the day', () => {
  const one = (day, percent) => ({ day, percent });
  const pairs = pairByDay(
    [one('2026-12-15', 51), one('2026-12-15', 100), one('2026-12-16', 19)],
    [one('2026-12-15', 90), one('2026-12-17', 64), one('2026-12-17', 12)],
  );
  assert.deepEqual(Object.fromEntries(pairs), {
    '2026-12-15': [{ mine: one('2026-12-15', 51), theirs: one('2026-12-15', 90) }, { mine: one('2026-12-15', 100), theirs: null }],
    '2026-12-16': [{ mine: one('2026-12-16', 19), theirs: null }],
    '2026-12-17': [{ mine: null, theirs: one('2026-12-17', 64) }, { mine: null, theirs: one('2026-12-17', 12) }],
  });
});
