import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { importLogs, loadStore, makeImporter } from '../src/store.js';

function setUp() {
  const home = mkdtempSync(join(tmpdir(), 'usage-store-'));
  mkdirSync(join(home, 'dev', 'garden', '.git'), { recursive: true });
  const logsDir = join(home, '.claude', 'projects');
  const dataDir = join(home, 'data');
  const write = (name, ...lines) => {
    const file = join(logsDir, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, lines.map(line => JSON.stringify(line) + '\n').join(''));
    return file;
  };
  return { home, logsDir, dataDir, write, run: () => importLogs({ logsDir, dataDir, home }), load: () => loadStore(dataDir) };
}

const said = (home, id, { out = 10, t = '2026-12-16T15:00:00.000Z', text = 'private words' } = {}) => ({
  type: 'assistant', timestamp: t, cwd: `${home}/dev/garden`, requestId: `req-${id}`,
  message: { id, model: 'claude-opus-5-5', usage: { input_tokens: 1, output_tokens: out }, content: [
    { type: 'text', text }, { type: 'tool_use', name: 'Read', input: { file_path: `${home}/dev/garden/private-file.js` } }] },
});
const limit = (t, resetsAt) => ({
  type: 'assistant', timestamp: t, isApiErrorMessage: true, quotaLimits: { rateLimitType: 'five_hour', resetsAt: Date.parse(resetsAt) / 1000 },
  message: { id: 'x', model: '<synthetic>', content: [] },
});

test('a second import of the same logs adds nothing', async () => {
  const s = setUp();
  s.write('p/a.jsonl', said(s.home, 'm1'), said(s.home, 'm2'));
  assert.deepEqual(await s.run(), { files: 1, added: 2, updated: 0, failed: 0 });
  assert.deepEqual(await s.run(), { files: 0, added: 0, updated: 0, failed: 0 });
  assert.equal((await s.load()).messages.length, 2);
});

test('the same message in two files counts once, at its highest output', async () => {
  const s = setUp();
  s.write('p/a.jsonl', said(s.home, 'm1', { out: 5 }));
  s.write('p/b.jsonl', said(s.home, 'm1', { out: 90 }));
  s.write('p/c.jsonl', said(s.home, 'm1', { out: 7 }));
  await s.run();
  assert.deepEqual((await s.load()).messages.map(m => m.out), [90]);
});

test('a message survives its log being deleted', async () => {
  const s = setUp();
  const file = s.write('p/a.jsonl', said(s.home, 'm1'));
  await s.run();
  rmSync(file);
  await s.run();
  assert.equal((await s.load()).messages.length, 1);
});

test('a half line is picked up once finished', async () => {
  const s = setUp();
  const file = s.write('p/a.jsonl', said(s.home, 'm1'));
  const next = JSON.stringify(said(s.home, 'm2'));
  appendFileSync(file, next.slice(0, 60));
  await s.run();
  assert.equal((await s.load()).messages.length, 1);
  appendFileSync(file, next.slice(60) + '\n');
  assert.equal((await s.run()).added, 1);
  assert.equal((await s.load()).messages.length, 2);
});

test('includes subagent logs', async () => {
  const s = setUp();
  s.write('p/session/subagents/agent-x.jsonl', said(s.home, 'm1'));
  assert.equal((await s.run()).added, 1);
});

test('an unusual line break inside a message does not split its line', async () => {
  const s = setUp();
  s.write('p/a.jsonl', said(s.home, 'm1', { text: 'one two three\r' }));
  assert.equal((await s.run()).added, 1);
});

test('stores no text and no paths', async () => {
  const s = setUp();
  s.write('p/secret-log-name.jsonl', said(s.home, 'm1'), limit('2026-12-16T15:30:00.000Z', '2026-12-16T18:00:00Z'));
  await s.run();
  const saved = readdirSync(s.dataDir).map(name => readFileSync(join(s.dataDir, name), 'utf8')).join('');
  assert.ok(saved.includes('garden'));
  for (const text of ['private words', 'private-file', s.home, 'secret-log-name']) assert.ok(!saved.includes(text), text);
});

test('a crash while saving keeps the old copy', async () => {
  const s = setUp();
  s.write('p/a.jsonl', said(s.home, 'm1'));
  await s.run();
  writeFileSync(join(s.dataDir, 'messages.jsonl.tmp'), '{"id":"half');
  assert.equal((await s.load()).messages.length, 1);
  s.write('p/b.jsonl', said(s.home, 'm2'));
  await s.run();
  assert.equal((await s.load()).messages.length, 2);
  assert.equal(existsSync(join(s.dataDir, 'messages.jsonl.tmp')), false);
});

test('repeated limit messages in one cycle keep the first', async () => {
  const s = setUp();
  s.write('p/a.jsonl', limit('2026-12-16T15:40:00.000Z', '2026-12-16T18:00:00Z'), limit('2026-12-16T15:30:00.000Z', '2026-12-16T18:00:01Z'));
  await s.run();
  assert.deepEqual((await s.load()).hits.map(h => h.at), ['2026-12-16T15:30:00.000Z']);
});

test('messages load oldest first', async () => {
  const s = setUp();
  s.write('p/a.jsonl', said(s.home, 'late', { t: '2026-12-16T16:00:00.000Z' }), said(s.home, 'early', { t: '2026-12-16T14:00:00.000Z' }));
  await s.run();
  assert.deepEqual((await s.load()).messages.map(m => m.id), ['early:req-early', 'late:req-late']);
});

test('no logs and no data yet is empty, not an error', async () => {
  const s = setUp();
  assert.deepEqual(await s.load(), { messages: [], hits: [] });
  assert.deepEqual(await s.run(), { files: 0, added: 0, updated: 0, failed: 0 });
});

test('an import asked for during an import joins it', async () => {
  const s = setUp();
  s.write('p/a.jsonl', said(s.home, 'm1'));
  const importer = makeImporter({ logsDir: s.logsDir, dataDir: s.dataDir, home: s.home });
  assert.equal(importer.busy, false);
  const first = importer.run();
  assert.equal(importer.busy, true);
  assert.equal(importer.run(), first);
  assert.equal((await first).added, 1);
  assert.equal(importer.busy, false);
  assert.equal((await importer.run()).added, 0);
});

test('one unreadable folder does not stop the rest, and is reported', async () => {
  const s = setUp();
  s.write('open/a.jsonl', said(s.home, 'm1'));
  s.write('shut/b.jsonl', said(s.home, 'm2'));
  const shut = join(s.logsDir, 'shut');
  chmodSync(shut, 0o000);
  const importer = makeImporter({ logsDir: s.logsDir, dataDir: s.dataDir, home: s.home });
  try {
    assert.deepEqual(await importer.run(), { files: 1, added: 1, updated: 0, failed: 1 });
    assert.equal(importer.trouble, true);
  } finally {
    chmodSync(shut, 0o755);
  }
  assert.deepEqual(await importer.run(), { files: 1, added: 1, updated: 0, failed: 0 });
  assert.equal(importer.trouble, false);
});

test('an import that cannot save is reported', async () => {
  const s = setUp();
  s.write('p/a.jsonl', said(s.home, 'm1'));
  mkdirSync(join(s.dataDir, 'messages.jsonl.tmp'), { recursive: true });
  const importer = makeImporter({ logsDir: s.logsDir, dataDir: s.dataDir, home: s.home });
  await assert.rejects(importer.run());
  assert.equal(importer.trouble, true);
});

test('if our copy is lost, the logs are read again', async () => {
  const s = setUp();
  s.write('p/a.jsonl', said(s.home, 'm1'));
  await s.run();
  writeFileSync(join(s.dataDir, 'messages.jsonl'), '');
  await s.run();
  assert.equal((await s.load()).messages.length, 1);
});
