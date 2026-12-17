import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildData } from '../src/data.js';

const message = id => JSON.stringify({ id, t: '2026-12-16T15:00:00.000Z', model: 'claude-opus-5-5', in: 0, cw5: 0, cw1: 0, cr: 0, out: 1e5, project: 'garden' }) + '\n';

function setUp() {
  const dataDir = mkdtempSync(join(tmpdir(), 'usage-data-'));
  writeFileSync(join(dataDir, 'messages.jsonl'), message('a'));
  const options = { dataDir, account: { plan: 'Pro', signInEnds: null }, importing: false, trouble: {}, now: new Date('2026-12-17T12:03:00Z') };
  return { dataDir, ask: more => buildData({ ...options, ...more }) };
}

test('nothing changed means nothing is rebuilt', async () => {
  const { ask } = setUp();
  const first = await ask();
  assert.equal(first.cycles.length, 1);
  assert.equal(await ask({ now: new Date('2026-12-17T12:04:00Z') }), first);
});

test('anything that could change the answer rebuilds it', async () => {
  const { dataDir, ask } = setUp();
  const changes = {
    'a new message': () => appendFileSync(join(dataDir, 'messages.jsonl'), message('b')),
    'a new reading': () => appendFileSync(join(dataDir, 'readings.jsonl'), '{"at":"2026-12-17T12:00:00.000Z","ok":true,"session":null,"weekly":null}\n'),
    'a limit hit': () => appendFileSync(join(dataDir, 'hits.jsonl'), '{"at":"2026-12-16T16:00:00.000Z","kind":"session","resetsAt":"2026-12-16T18:00:00.000Z"}\n'),
    'new groups': () => writeFileSync(join(dataDir, 'groups.json'), '{"groups":[{"id":"general","name":"Other","color":"#338ced"}],"projects":{}}'),
    'a friend': () => writeFileSync(join(dataDir, 'friend.json'), '{"label":"Alex","data":{"version":1,"plan":"Max","recorded_from":null,"days":{}}}'),
  };
  let last = await ask();
  for (const [name, change] of Object.entries(changes)) {
    change();
    const next = await ask();
    assert.notDeepEqual(next, last, name);
    last = next;
  }
  for (const [name, more] of Object.entries({
    'another plan': { account: { plan: 'Max', signInEnds: null } },
    'sign-in ending': { account: { plan: 'Pro', signInEnds: '2026-12-18T12:00:00.000Z' } },
    'an import running': { importing: true },
    'trouble saving': { trouble: { saving: true } },
  })) assert.notDeepEqual(await ask(more), last, name);
});

test('time passing rebuilds it too: cycles finish and sign-ins run out', async () => {
  const { ask } = setUp();
  const first = await ask();
  assert.notEqual(await ask({ now: new Date('2026-12-17T12:10:00Z') }), first);
});

test('someone new sees their projects in groups, and they are saved once the logs are in', async () => {
  const { dataDir, ask } = setUp();
  const saved = () => existsSync(join(dataDir, 'groups.json'));
  appendFileSync(join(dataDir, 'messages.jsonl'), message('old').replace('2026-12-16', '2026-12-01').replace('garden', 'notes'));
  assert.deepEqual((await ask({ importing: true })).groups.groups.map(group => group.name).toSorted(), ['Garden', 'General', 'Notes']);
  assert.equal(saved(), false);
  const { groups } = await ask();
  assert.equal(saved(), true);
  assert.deepEqual((await ask()).groups, groups);
});
