process.env.TZ = 'America/New_York';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildExport, loadFriend, removeFriend, saveFriend, validateImport } from '../src/share.js';

const cycle = (start, percent, project = 'garden') => ({
  start, end: new Date(Date.parse(start) + 5 * 3600e3).toISOString(), percent, source: 'estimated', hitAt: null,
  tokens: 123456789, shares: { [project]: 1 }, slots: Array(20).fill(project),
});
const cycles = [
  cycle('2026-12-15T16:40:00.000Z', 51), cycle('2026-12-15T23:00:00.000Z', 100),
  cycle('2026-12-16T14:50:00.000Z', 18.6), cycle('2026-12-16T19:50:00.000Z', 16), cycle('2026-12-17T04:20:00.000Z', 43),
];
const input = { cycles, plan: 'Pro', recordedFrom: '2026-12-17' };

test('export holds exactly the agreed fields', () => {
  const x = buildExport(input);
  assert.deepEqual(Object.keys(x), ['version', 'plan', 'recorded_from', 'days']);
  assert.deepEqual(x, {
    version: 1, plan: 'Pro', recorded_from: '2026-12-17', days: { '2026-12-15': [51, 100], '2026-12-16': [19, 16, 43] },
  });
});

test('export leaks nothing', () => {
  const text = JSON.stringify(buildExport({ ...input, cycles: [...cycles, cycle('2026-12-17T15:00:00.000Z', 30, 'secret-client')] }));
  for (const word of ['secret', 'T15', '15:00', '123456789', 'estimated', 'slots']) assert.ok(!text.includes(word), word);
});

test('values are whole numbers, at most 100, and any use is at least 1', () => {
  const only = percent => Object.values(buildExport({ ...input, cycles: [cycle('2026-12-15T16:40:00.000Z', percent)] }).days)[0][0];
  assert.deepEqual([146, 18.6, 0.2].map(only), [100, 19, 1]);
});

test('at most five per day', () => {
  const six = [30, 20, 5, 40, 50, 60].map((percent, i) => cycle(`2026-12-15T${12 + i}:00:00.000Z`, percent));
  assert.deepEqual(buildExport({ ...input, cycles: six }).days['2026-12-15'], [30, 20, 40, 50, 60]);
});

test('our own export imports', () => {
  assert.deepEqual(validateImport(buildExport(input)), { ok: true, data: buildExport(input) });
  assert.equal(validateImport(JSON.parse(JSON.stringify(buildExport({ ...input, recordedFrom: null })))).ok, true);
  assert.equal(validateImport(buildExport({ ...input, cycles: [] })).ok, true);
});

const good = { version: 1, plan: 'Max', recorded_from: '2026-12-01', days: { '2026-12-15': [51, 100] } };
const { plan, ...missing } = good;
const days = value => ({ ...good, days: value });
const refused = {
  'an extra field': { ...good, name: 'Alex' },
  'a missing field': missing,
  'another version': { ...good, version: 2 },
  'an unknown plan': { ...good, plan: 'Team' },
  'a date that does not exist': days({ '2026-02-30': [5] }),
  'a date in another shape': days({ '12/15/2026': [5] }),
  'six values in a day': days({ '2026-12-15': [1, 2, 3, 4, 5, 6] }),
  'an empty day': days({ '2026-12-15': [] }),
  'a value below 0': days({ '2026-12-15': [-1] }),
  'a value above 100': days({ '2026-12-15': [101] }),
  'a part of a percent': days({ '2026-12-15': [12.5] }),
  'a number in quotes': days({ '2026-12-15': ['12'] }),
  'a day that is not a list': days({ '2026-12-15': { 0: 5 } }),
  'days as a list': days([[5]]),
  'a list': [good],
  'nothing': null,
  'text': 'hello',
  'a recording date that does not exist': { ...good, recorded_from: '2026-13-01' },
  'too many days': days(Object.fromEntries(Array.from({ length: 3701 }, (_, i) => [new Date(Date.UTC(2015, 0, 1 + i)).toISOString().slice(0, 10), [1]]))),
  'a __proto__ day': JSON.parse('{"version":1,"plan":"Max","recorded_from":null,"days":{"__proto__":[5]}}'),
  'a __proto__ field': JSON.parse('{"version":1,"plan":"Max","recorded_from":null,"days":{},"__proto__":{}}'),
  'a constructor day': days({ constructor: [5] }),
};
for (const [name, value] of Object.entries(refused)) {
  test(`refuses ${name}`, () => assert.deepEqual(validateImport(value), { ok: false, error: 'Not a usage file' }));
}

test('a friend is saved, loaded, replaced and removed', async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'usage-share-')), 'not-made-yet');
  assert.equal(await loadFriend(dir), null);
  assert.deepEqual(await saveFriend(dir, { label: ' Alex ', data: good }), { ok: true });
  assert.deepEqual(await loadFriend(dir), { label: 'Alex', data: good });
  await saveFriend(dir, { label: 'Sam', data: { ...good, plan: 'Pro' } });
  assert.equal((await loadFriend(dir)).label, 'Sam');
  await removeFriend(dir);
  await removeFriend(dir);
  assert.equal(await loadFriend(dir), null);
});

test('a bad friend changes nothing', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'usage-share-'));
  await saveFriend(dir, { label: 'Alex', data: good });
  for (const bad of [null, { label: 'Sam' }, { label: '', data: good }, { label: 'x'.repeat(25), data: good }, { label: 7, data: good },
    { label: 'Sam', data: refused['a list'] }, { label: 'Sam', data: good, more: 1 }]) {
    assert.equal((await saveFriend(dir, bad)).ok, false);
  }
  assert.equal((await loadFriend(dir)).label, 'Alex');
});
