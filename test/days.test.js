process.env.TZ = 'America/New_York';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayOf, dayStart, lastDays } from '../web/days.js';

test('a day runs 6am to 6am', () => {
  assert.equal(dayOf('2026-12-17T05:59:00-05:00'), '2026-12-16');
  assert.equal(dayOf('2026-12-17T06:00:00-05:00'), '2026-12-17');
  assert.equal(dayOf('2026-12-17T23:59:00-05:00'), '2026-12-17');
  assert.equal(dayOf('2027-01-01T02:00:00-05:00'), '2026-12-31');
});

test('a day starts at 6am local time, on both sides of a clock change', () => {
  assert.equal(dayStart('2026-10-31').toISOString(), '2026-10-31T10:00:00.000Z');
  assert.equal(dayStart('2026-11-01').toISOString(), '2026-11-01T11:00:00.000Z');
});

test('thirty days in order, across both clock changes', () => {
  for (const now of ['2026-11-10T12:00:00-05:00', '2027-03-20T12:00:00-04:00']) {
    const days = lastDays(30, now);
    assert.equal(new Set(days).size, 30);
    assert.deepEqual([...days].sort(), days);
    assert.equal(days.at(-1), now.slice(0, 10));
  }
});
