process.env.TZ = 'America/New_York';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daySpan } from '../web/days.js';
import { promoIn, promoNow, promoRuns, promoText, timesAt } from '../web/promos.js';

// The holiday offer of 2026 ran from 2pm on 21 December to 7pm on 3 January, New York time.
test('use counts half as much from the minute the holiday offer began until it ended', () => {
  assert.equal(timesAt('2026-12-21T13:59:59-05:00'), 1);
  assert.equal(timesAt('2026-12-21T14:00:00-05:00'), 2);
  assert.equal(timesAt('2027-01-03T18:59:59-05:00'), 2);
  assert.equal(timesAt('2027-01-03T19:00:00-05:00'), 1);
});

test('any overlap puts a cycle in an offer, and touching its edge does not', () => {
  const during = (start, end) => promoIn(start, end) !== null;
  assert.equal(during('2026-12-21T09:00:00-05:00', '2026-12-21T14:00:00-05:00'), false);
  assert.equal(during('2026-12-21T10:10:00-05:00', '2026-12-21T15:10:00-05:00'), true);
  assert.equal(during('2027-01-03T17:00:00-05:00', '2027-01-03T22:00:00-05:00'), true);
  assert.equal(during('2027-01-03T19:00:00-05:00', '2027-01-04T00:00:00-05:00'), false);
});

test('says when 2x covered only part of a cycle', () => {
  const text = (start, end) => promoText({ start, end });
  assert.equal(text('2026-12-20T10:00:00-05:00', '2026-12-20T15:00:00-05:00'), '');
  assert.equal(text('2026-12-25T10:00:00-05:00', '2026-12-25T15:00:00-05:00'), '2x limits');
  assert.equal(text('2026-12-21T10:10:00-05:00', '2026-12-21T15:10:00-05:00'), '2x limits from 2pm');
  assert.equal(text('2027-01-03T17:00:00-05:00', '2027-01-03T22:00:00-05:00'), '2x limits until 7pm');
});

test('a week covered in part names the day', () => {
  assert.equal(promoText({ start: '2026-12-17T23:00:00-05:00', end: '2026-12-24T23:00:00-05:00' }), '2x limits from 21 Dec');
  assert.equal(promoText({ start: '2026-12-31T23:00:00-05:00', end: '2027-01-07T23:00:00-05:00' }), '2x limits until 3 Jan');
});

test('marks the days an offer touched, counting a day from 6am', () => {
  const runs = days => promoRuns(days.map(daySpan)).map(({ from, count, text }) => [from, count, text]);
  assert.deepEqual(runs(['2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2027-01-03', '2027-01-04']), [[2, 3, '2x limits']]);
  assert.deepEqual(runs(['2026-12-19', '2026-12-20']), []);
});

test('says when an offer ran, and until when while it lasts', () => {
  const [{ about }] = promoRuns([daySpan('2026-12-25')]);
  assert.equal(about, 'Use counted half as much, from 2pm on 21 Dec to 7pm on 3 Jan');
  assert.equal(promoNow('2026-12-25T12:00:00-05:00'), '2x limits until 3 Jan');
  assert.equal(promoNow('2027-01-05T12:00:00-05:00'), '');
});
