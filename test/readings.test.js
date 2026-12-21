process.env.TZ = 'America/New_York';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  appendReading, loadReadings, roundReset, recordedCycles, recordedWeeks, status, idleVerdict,
} from '../src/readings.js';

const iso = time => new Date(`2026-12-17T${time.length === 5 ? time + ':00' : time}.000Z`).toISOString();
const weekly = { percent: 18, resetsAt: '2026-12-18T04:00:00.000Z' };
const r = (time, percent, reset) => ({ at: iso(time), ok: true, session: { percent, resetsAt: iso(reset) }, weekly });
const idle = time => ({ at: iso(time), ok: true, session: null, weekly });
const bad = (time, reason) => ({ at: iso(time), ok: false, reason });
const tempDir = () => mkdtempSync(join(tmpdir(), 'usage-readings-'));

test('rounds a reset time to the nearest 10 minutes', () => {
  assert.equal(roundReset(iso('18:19:58')), iso('18:20'));
  assert.equal(roundReset(iso('18:24:59')), iso('18:20'));
  assert.equal(roundReset(iso('18:25')), iso('18:30'));
});

test('a cycle keeps its highest reading', () =>
  assert.deepEqual(recordedCycles([r('14:00', 4, '18:20'), r('15:00', 40, '18:20'), r('16:00', 38, '18:20'), r('16:10', 38, '18:20')]),
    [{ start: iso('13:20'), end: iso('18:20'), percent: 40, since: 40, resetAt: null }]));

const percents = (...list) => list.map((percent, i) => r(`15:${i}0`, percent, '18:20'));

test('use after a limit reset adds to what was used before it', () =>
  assert.deepEqual(recordedCycles(percents(30, 60, 2, 25)),
    [{ start: iso('13:20'), end: iso('18:20'), percent: 85, since: 25, resetAt: iso('15:20') }]));

test('two resets in one period both count', () => {
  const [cycle] = recordedCycles(percents(60, 0, 40, 1, 10));
  assert.deepEqual([cycle.percent, cycle.since, cycle.resetAt], [110, 10, iso('15:30')]);
});

test('one low reading that goes straight back up is not a reset', () =>
  assert.equal(recordedCycles(percents(40, 0, 41))[0].percent, 41));

test('a drop waits for the next reading before it counts as a reset', () => {
  assert.equal(recordedCycles(percents(40, 0))[0].resetAt, null);
  assert.equal(recordedCycles(percents(40, 0, 0))[0].resetAt, iso('15:10'));
});

test('a drop of a few points is not a reset', () =>
  assert.equal(recordedCycles(percents(4, 1, 1))[0].percent, 4));

test('a reset counts for the week as well', () => {
  const week = (time, percent) => ({ ...idle(time), weekly: { ...weekly, percent } });
  const [one] = recordedWeeks([week('14:00', 26), week('14:10', 0), week('14:20', 3)]);
  assert.deepEqual([one.percent, one.since, one.resetAt], [29, 3, iso('14:10')]);
});

test('reset times a few seconds apart are one cycle', () =>
  assert.equal(recordedCycles([r('14:00', 4, '18:19:58'), r('14:10', 5, '18:20:01')]).length, 1));

test('two reset times are two cycles, oldest first', () =>
  assert.deepEqual(recordedCycles([r('14:00', 4, '18:20'), r('18:40', 9, '23:30')]).map(c => c.percent), [4, 9]));

test('a cycle that never left 0% is dropped', () =>
  assert.equal(recordedCycles([r('14:00', 0, '19:00'), r('14:10', 0, '19:10')]).length, 0));

test('failed readings add nothing', () => assert.equal(recordedCycles([bad('14:00', 'timeout')]).length, 0));

test('a reading with no cycle adds no cycle', () => assert.equal(recordedCycles([idle('14:00')]).length, 0));

test('weeks are seven days long', () =>
  assert.deepEqual(recordedWeeks([r('14:00', 4, '18:20'), { ...idle('15:00'), weekly: { ...weekly, percent: 21 } }, bad('15:10', 'failed')]),
    [{ start: '2026-12-11T04:00:00.000Z', end: '2026-12-18T04:00:00.000Z', percent: 21, since: 21, resetAt: null }]));

test('saved readings load back, oldest first', async () => {
  const dir = join(tempDir(), 'not-made-yet');
  await appendReading(dir, r('14:10', 5, '18:20'));
  await appendReading(dir, bad('14:00', 'timeout'));
  assert.deepEqual(await loadReadings(dir), [bad('14:00', 'timeout'), r('14:10', 5, '18:20')]);
});

test('no file yet is no readings', async () => assert.deepEqual(await loadReadings(tempDir()), []));

test('a cut-off last line does not lose the rest', async () => {
  const dir = tempDir();
  await appendReading(dir, r('14:00', 4, '18:20'));
  await appendReading(dir, r('14:10', 5, '18:20'));
  const file = join(dir, 'readings.jsonl');
  writeFileSync(file, readFileSync(file, 'utf8') + '{"at":"2026-12-17T15');
  assert.equal((await loadReadings(dir)).length, 2);
  await appendReading(dir, r('14:30', 6, '18:20'));
  assert.deepEqual((await loadReadings(dir)).map(x => x.session.percent), [4, 5, 6]);
});

const acct = { signedIn: true, plan: 'Pro', signInEnds: '2027-01-16T12:38:21.000Z' };
const now = iso('14:31');

test('no readings is waiting', () =>
  assert.deepEqual(status([], acct, now), { state: 'waiting', lastOkAt: null, message: null }));

test('a good reading is ok', () =>
  assert.deepEqual(status([r('14:00', 4, '18:20')], acct, now), { state: 'ok', lastOkAt: iso('14:00'), message: null }));

test('two failures are still ok, three are failing', () => {
  assert.equal(status([r('14:00', 4, '18:20'), bad('14:10', 'timeout'), bad('14:20', 'timeout')], acct, now).state, 'ok');
  const s = status([r('14:00', 4, '18:20'), ...['14:10', '14:20', '14:30'].map(t => bad(t, 'signed-out'))], acct, now);
  assert.deepEqual([s.state, s.message, s.lastOkAt], ['failing', 'Signed out. Run claude auth login', iso('14:00')]);
});

test('a failure with no good reading before it is failing at once', () =>
  assert.equal(status([bad('14:10', 'not-found')], acct, now).state, 'failing'));

test('each failure says what went wrong', () => {
  const message = reason => status([bad('14:10', reason)], acct, now).message;
  assert.equal(message('timeout'), 'No reading from Claude Code');
  assert.equal(message('failed'), 'No reading from Claude Code');
  assert.equal(message('not-found'), 'Claude Code not found');
  assert.equal(message('format'), 'Claude Code changed its report');
});

test('warns three days before sign-in ends', () => {
  const message = signInEnds => status([r('14:00', 4, '18:20')], { ...acct, signInEnds }, now).message;
  assert.equal(message('2026-12-19T12:00:00.000Z'), 'Sign in again by Dec 19');
  assert.equal(message('2026-12-21T12:00:00.000Z'), null);
  assert.equal(message(null), null);
});

test('an end date already past says nothing while readings still arrive', () =>
  assert.equal(status([r('14:00', 4, '18:20')], { ...acct, signInEnds: iso('13:00') }, now).message, null));

test('readings that cannot be saved are failing at once', () => {
  const s = status([r('06:00', 4, '10:20')], acct, now, { trouble: { saving: true } });
  assert.deepEqual([s.state, s.message, s.lastOkAt], ['failing', "Can't save readings. Check disk space", iso('06:00')]);
});

test('logs that cannot be copied are failing, behind any problem with readings', () => {
  const trouble = { logs: true };
  assert.deepEqual(status([r('14:00', 4, '18:20')], acct, now, { trouble }).message, "Can't copy some logs. See usage.log");
  assert.equal(status([bad('14:10', 'not-found')], acct, now, { trouble }).message, 'Claude Code not found');
});

test('work in the logs but no 5-hour row for 30 minutes means the report changed', () => {
  const none = ['14:00', '14:10', '14:20', '14:30'].map(idle);
  const message = (readings, times, account = acct) =>
    status(readings, account, now, { messages: times.map(time => ({ t: iso(time) })) }).message;
  assert.equal(message(none, ['14:05']), 'Claude Code changed its report');
  assert.equal(message(none, []), null); // nothing used
  assert.equal(message(none, ['13:55']), null); // used before the last cycle ended
  assert.equal(message(none, ['14:15']), null); // not long enough to be sure
  assert.equal(message([...none, r('14:31', 1, '19:20')], ['14:05']), null); // it came back
  assert.equal(message(none, ['14:05'], { ...acct, plan: 'Ultra' }), null); // has no 5-hour limit
});

test('works before the account is known', () =>
  assert.equal(status([r('14:00', 4, '18:20')], null, now).state, 'ok'));

test('idle check: no cycle in three readings is ok', () =>
  assert.equal(idleVerdict([idle('14:00'), idle('14:10'), idle('14:20')], []), 'ok'));

test('idle check: 0% with a sliding reset is ok', () =>
  assert.equal(idleVerdict([r('14:00', 0, '19:00'), r('14:10', 0, '19:10'), r('14:20', 0, '19:20')], []), 'ok'));

test('idle check: 0% with a fixed reset means readings start cycles', () =>
  assert.equal(idleVerdict([r('14:00', 0, '19:00'), r('14:10', 0, '19:00:02'), r('14:20', 0, '19:00')], []), 'starts-cycles'));

test('idle check: fewer than three is not yet', () => {
  assert.equal(idleVerdict([idle('14:00'), idle('14:10')], []), 'not-yet');
  assert.equal(idleVerdict([idle('14:00'), bad('14:10', 'timeout'), idle('14:20')], []), 'not-yet');
});

test('idle check: still holds after work has started again', () =>
  assert.equal(idleVerdict([idle('14:00'), idle('14:10'), idle('14:20'), r('14:30', 3, '19:20')], []), 'ok'));

test('idle check: a cycle started by our own message is not blamed on the readings', () =>
  assert.equal(idleVerdict([r('14:00', 0, '18:50'), r('14:10', 0, '18:50'), r('14:20', 0, '18:50')],
    [{ t: iso('13:51') }]), 'not-yet'));
