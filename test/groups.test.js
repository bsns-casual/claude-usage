import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadGroups, saveGroups, validateGroups } from '../src/groups.js';

const tempDir = () => mkdtempSync(join(tmpdir(), 'usage-groups-'));
const general = { id: 'general', name: 'General', color: '#b4b4ba' };
const games = { id: 'games', name: 'Games', color: '#338ced' };
const value = (groups, projects = {}) => ({ groups, projects });

test('starts with one group that holds everything', async () =>
  assert.deepEqual(await loadGroups(tempDir()), { groups: [{ id: 'general', name: 'General', color: '#338ced' }], projects: {} }));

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
