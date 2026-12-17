import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { groupsFor, loadGroups, saveGroups, startingGroups, validateGroups } from '../src/groups.js';
import { GROUP_COLORS, MAX_GROUPS, NEXT_COLORS, RETIRED_COLORS } from '../web/colors.js';

const tempDir = () => mkdtempSync(join(tmpdir(), 'usage-groups-'));
const general = { id: 'general', name: 'General', color: '#b4b4ba' };
const games = { id: 'games', name: 'Games', color: '#338ced' };
const value = (groups, projects = {}) => ({ groups, projects });

test('starts with one gray group that holds everything', async () =>
  assert.deepEqual(await loadGroups(tempDir()), { groups: [general], projects: {} }));

test('saved groups load back', async () => {
  const dir = join(tempDir(), 'not-made-yet');
  const wanted = value([{ ...games, name: 'Play' }, { ...general, name: 'Other' }], { garden: 'games' });
  assert.deepEqual(await saveGroups(dir, wanted), { ok: true });
  assert.deepEqual(await loadGroups(dir), wanted);
});

test('projects of a deleted group fall back to General', async () => {
  const dir = tempDir();
  await saveGroups(dir, value([general], { garden: 'games', notes: 'general' }));
  assert.deepEqual((await loadGroups(dir)).projects, {});
});

test('names are trimmed when saved', async () => {
  const dir = tempDir();
  await saveGroups(dir, value([{ ...games, name: '  Play ' }, general]));
  assert.equal((await loadGroups(dir)).groups[0].name, 'Play');
});

const refused = {
  'General missing': value([games]),
  'a color not on the list': value([{ ...games, color: '#ffffff' }, general]),
  'an empty name': value([{ ...games, name: '  ' }, general]),
  'a name over 24 characters': value([{ ...games, name: 'x'.repeat(25) }, general]),
  'two groups with one name': value([{ ...games, name: 'general' }, general]),
  'two groups with one id': value([games, { ...games, name: 'Other' }, general]),
  'an odd id': value([{ ...games, id: '@outside' }, general]),
  'an extra field': value([{ ...games, html: '<b>' }, general]),
  'a project with no group name': value([general], { garden: 7 }),
  'no projects': { groups: [general] },
  'groups that are not a list': value({ general }),
  'nothing': null,
  'a list': [],
};
for (const [name, bad] of Object.entries(refused)) {
  test(`refuses ${name}`, () => {
    const answer = validateGroups(bad);
    assert.equal(answer.ok, false);
    assert.equal(typeof answer.error, 'string');
  });
}

test('a name of exactly 24 characters is fine', () =>
  assert.deepEqual(validateGroups(value([{ ...games, name: 'x'.repeat(24) }, general])), { ok: true }));

test('a bad value leaves the saved file untouched', async () => {
  const dir = tempDir();
  await saveGroups(dir, value([general]));
  const before = readFileSync(join(dir, 'groups.json'), 'utf8');
  assert.equal((await saveGroups(dir, refused['an empty name'])).ok, false);
  assert.equal(readFileSync(join(dir, 'groups.json'), 'utf8'), before);
  const empty = tempDir();
  await saveGroups(empty, null);
  assert.equal(existsSync(join(empty, 'groups.json')), false);
});

test('a damaged file gives the starting groups', async () => {
  const dir = tempDir();
  writeFileSync(join(dir, 'groups.json'), '{"groups":');
  assert.equal((await loadGroups(dir)).groups.length, 1);
});

// ---- Colors ----

test('twelve different colors, handed out blue first and gray last', () => {
  assert.equal(new Set(GROUP_COLORS).size, MAX_GROUPS);
  assert.deepEqual(NEXT_COLORS.toSorted(), GROUP_COLORS.toSorted());
  assert.deepEqual([NEXT_COLORS[0], NEXT_COLORS.at(-1)], ['#338ced', '#b4b4ba']);
});

test('groups saved with a color that is no longer offered still load', async () => {
  assert.ok(RETIRED_COLORS.length);
  for (const color of RETIRED_COLORS) {
    assert.ok(!GROUP_COLORS.includes(color), color);
    const dir = tempDir();
    const saved = value([{ ...games, color }, general], { garden: 'games' });
    writeFileSync(join(dir, 'groups.json'), JSON.stringify(saved));
    assert.deepEqual(await loadGroups(dir), saved);
  }
});

test('more groups than the page offers still load', () => {
  const many = Array.from({ length: MAX_GROUPS + 3 }, (_, i) => ({ id: `g${i}`, name: `Group ${i}`, color: GROUP_COLORS[i % MAX_GROUPS] }));
  assert.equal(validateGroups(value([...many, general])).ok, true);
});

// ---- Groups for someone new ----

const DAY = 24 * 60 * 60 * 1000;
const now = new Date('2026-12-17T17:00:00Z');
const cycle = (daysAgo, shares, percent = 100) => ({ start: new Date(now - daysAgo * DAY).toISOString(), percent, shares });
const given = list => startingGroups(list, now);
const names = ({ groups }) => groups.map(group => group.name);

test('projects with at least 10% get a group, biggest first, and the rest stay in General', () => {
  const answer = given([cycle(2, { garden: 0.5, notes: 0.3, 'my-garden-plan': 0.11, tiny: 0.09 })]);
  assert.deepEqual(names(answer), ['Garden', 'Notes', 'My garden plan', 'General']);
  assert.deepEqual(answer.groups.map(group => group.color), [...NEXT_COLORS.slice(0, 3), '#b4b4ba']);
  assert.deepEqual(Object.keys(answer.projects), ['garden', 'notes', 'my-garden-plan']);
  assert.equal(validateGroups(answer).ok, true);
});

test('five at most', () =>
  assert.equal(given([cycle(1, Object.fromEntries('abcdefgh'.split('').map(name => [name, 1 / 8])))]).groups.length, 6));

test('many small projects: the three biggest get one anyway', () => {
  const shares = Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`p${i}`, (20 - i) / 195]));
  assert.deepEqual(names(given([cycle(1, shares)])), ['P0', 'P1', 'P2', 'General']);
});

test('how full a cycle got counts, and nothing over 100 counts extra', () => {
  const answer = given([cycle(1, { small: 1 }, 5), cycle(2, { a: 1 }, 100), cycle(3, { b: 1 }, 300), cycle(4, { b: 0.1, c: 0.9 }, 100)]);
  assert.deepEqual(names(answer), ['B', 'A', 'C', 'General']);
});

test('only the last 30 days count, unless there was nothing in them', () => {
  assert.deepEqual(names(given([cycle(40, { old: 1 }), cycle(2, { garden: 1 })])), ['Garden', 'General']);
  assert.deepEqual(names(given([cycle(40, { old: 1 })])), ['Old', 'General']);
});

test('use outside Claude Code is not a project', () => {
  assert.deepEqual(names(given([cycle(1, { '@outside': 0.9, garden: 0.1 })])), ['Garden', 'General']);
  assert.deepEqual(given([cycle(1, { '@outside': 1 })]), { groups: [general], projects: {} });
  assert.deepEqual(given([]), { groups: [general], projects: {} });
});

test('names made from projects are always allowed', () => {
  const odd = ['some-long-project-name-41', 'some-long-project-name-42', 'general', '---', 'été_2026'];
  const answer = given([cycle(1, Object.fromEntries(odd.map((name, i) => [name, 0.3 - i * 0.04])))]);
  assert.deepEqual(names(answer), ['Some long project name 4', 'Some long project name 2', 'General 2', 'Project', 'Été 2026', 'General']);
  assert.equal(validateGroups(answer).ok, true);
});

const old = [cycle(20, { garden: 0.6, notes: 0.4 })];
const saved = dir => existsSync(join(dir, 'groups.json'));

test('the first groups are saved, so they stay as they are', async () => {
  const dir = tempDir();
  const first = await groupsFor(dir, { cycles: old, now, settled: true });
  assert.deepEqual(names(first), ['Garden', 'Notes', 'General']);
  assert.deepEqual(await groupsFor(dir, { cycles: [cycle(1, { other: 1 })], now, settled: true }), first);
});

test('saved groups are left alone, even a damaged file', async () => {
  const dir = tempDir();
  await saveGroups(dir, value([general]));
  assert.deepEqual(await groupsFor(dir, { cycles: old, now, settled: true }), value([general]));
  writeFileSync(join(dir, 'groups.json'), '{"groups":');
  assert.deepEqual(await groupsFor(dir, { cycles: old, now, settled: true }), value([general]));
  assert.equal(readFileSync(join(dir, 'groups.json'), 'utf8'), '{"groups":');
});

test('someone new to Claude Code is not stuck with their first project', async () => {
  const dir = tempDir();
  assert.deepEqual(names(await groupsFor(dir, { cycles: [cycle(1, { first: 1 })], now, settled: true })), ['First', 'General']);
  assert.equal(saved(dir), false);
  assert.deepEqual(names(await groupsFor(dir, { cycles: [cycle(15, { first: 0.5, next: 0.5 })], now, settled: true })), ['First', 'Next', 'General']);
  assert.equal(saved(dir), true);
});

test('nothing is saved while logs are still being read, or before there is a project', async () => {
  const dir = tempDir();
  await groupsFor(dir, { cycles: old, now, settled: false });
  await groupsFor(dir, { cycles: [cycle(20, { '@outside': 1 })], now, settled: true });
  assert.equal(saved(dir), false);
});
