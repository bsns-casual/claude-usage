import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLog } from '../src/logs.js';

// Any folder under /dev is a repository in these tests; everything else isn't.
const findProject = path => /^(?:~|\/Users\/me)\/dev\/([^/]+)/.exec(path)?.[1] ?? null;
const parse = lines => parseLog((async function* () {
  for (const line of lines) yield typeof line === 'string' ? line : JSON.stringify(line);
})(), findProject);

let count = 0;
function said({ id = `m${++count}`, out = 10, content = [], cwd = '/Users/me/dev/notes', model = 'claude-opus-5-5', t = '2026-12-16T15:00:00.000Z' } = {}) {
  return {
    type: 'assistant', timestamp: t, cwd, requestId: `req-${id}`,
    message: { id, model, content, usage: {
      input_tokens: 1, output_tokens: out, cache_read_input_tokens: 300, cache_creation_input_tokens: 70,
      cache_creation: { ephemeral_5m_input_tokens: 20, ephemeral_1h_input_tokens: 50 },
    } },
  };
}
const uses = (name, input) => [{ type: 'tool_use', name, input }];
const limit = (t, text, quotaLimits) => ({
  type: 'assistant', timestamp: t, isApiErrorMessage: true, ...(quotaLimits && { quotaLimits }),
  message: { id: 'x', model: '<synthetic>', content: [{ type: 'text', text }], usage: { input_tokens: 0, output_tokens: 0 } },
});

test('keeps the token counts, model and time, and nothing else', async () => {
  const { messages } = await parse([said({ id: 'a', content: [{ type: 'text', text: 'private words' }] })]);
  assert.deepEqual(messages, [{
    id: 'a:req-a', t: '2026-12-16T15:00:00.000Z', model: 'claude-opus-5-5',
    in: 1, cw5: 20, cw1: 50, cr: 300, out: 10, project: 'notes',
  }]);
});

test('cache writes with no breakdown count as 5-minute ones', async () => {
  const line = said();
  delete line.message.usage.cache_creation;
  const [message] = (await parse([line])).messages;
  assert.deepEqual([message.cw5, message.cw1], [70, 0]);
});

test('one message on four lines counts once, at its highest output', async () => {
  const { messages } = await parse([1, 1, 80, 200].map(out => said({ id: 'same', out })));
  assert.deepEqual(messages.map(m => m.out), [200]);
});

test('project follows the files being worked on', async () => {
  const { messages } = await parse([
    said(), said({ content: uses('Read', { file_path: '/Users/me/dev/garden/a.js' }) }), said(),
  ]);
  assert.deepEqual(messages.map(m => m.project), ['notes', 'garden', 'garden']);
});

test('a message that names its file on a later line still moves', async () => {
  const { messages } = await parse([
    said({ id: 'split', out: 200 }), said({ id: 'split', out: 200, content: uses('Edit', { file_path: '/Users/me/dev/garden/a.js' }) }),
  ]);
  assert.deepEqual(messages.map(m => m.project), ['garden']);
});

test('a path inside a command counts', async () => {
  const { messages } = await parse([said({ content: uses('Bash', { command: 'cd ~/dev/kitchen && ls' }) })]);
  assert.equal(messages[0].project, 'kitchen');
});

test('a path outside any repository changes nothing', async () => {
  const { messages } = await parse([
    said({ content: uses('Read', { file_path: '/Users/me/dev/garden/a.js' }) }),
    said({ content: uses('Read', { file_path: '/tmp/x' }) }),
  ]);
  assert.equal(messages[1].project, 'garden');
});

test('with no repository at all, uses the folder name of cwd', async () => {
  const { messages } = await parse([said({ cwd: '/Users/me/Documents/taxes' })]);
  assert.equal(messages[0].project, 'taxes');
});

test('skips a half-written last line', async () => {
  const { messages } = await parse([said(), '{"type":"assis']);
  assert.equal(messages.length, 1);
});

test('skips odd lines without throwing', async () => {
  const { messages } = await parse(['', 'null', '[]', '{"type":"assistant"}', '{"type":"user","message":{"content":"hi"}}',
    said({ t: 'yesterday' }), limit('yesterday', "You've hit your session limit · resets 11pm (America/New_York)"), said()]);
  assert.equal(messages.length, 1);
});

test('skips <synthetic> messages', async () => {
  const { messages } = await parse([said({ model: '<synthetic>' })]);
  assert.equal(messages.length, 0);
});

test('limit hit, new format', async () => {
  const { hits, messages } = await parse([
    limit('2026-05-11T18:00:00.000Z', "You've hit your 5-hour limit · resets 4pm (America/New_York)", { rateLimitType: 'five_hour', resetsAt: 1778529600 })]);
  assert.deepEqual(hits, [{ at: '2026-05-11T18:00:00.000Z', kind: 'session', resetsAt: '2026-05-11T20:00:00.000Z' }]);
  assert.equal(messages.length, 0);
});

test('limit hit, old format', async () => {
  const { hits } = await parse([limit('2026-05-10T02:05:00.000Z', "You've hit your session limit · resets 12:40am (America/New_York)")]);
  assert.deepEqual(hits, [{ at: '2026-05-10T02:05:00.000Z', kind: 'session', resetsAt: '2026-05-10T04:40:00.000Z' }]);
});

test('weekly hit', async () => {
  const { hits } = await parse([limit('2026-05-12T15:00:00.000Z', "You've hit your weekly limit · resets May 15 at 12am (America/New_York)")]);
  assert.deepEqual(hits, [{ at: '2026-05-12T15:00:00.000Z', kind: 'weekly', resetsAt: '2026-05-15T04:00:00.000Z' }]);
});

test('other errors and limits we do not track are not hits', async () => {
  const { hits } = await parse([
    limit('2026-12-16T02:00:00.000Z', 'Overloaded'),
    limit('2026-12-16T02:00:00.000Z', "You've hit your session limit · resets 11pm (Not/AZone)"),
    limit('2026-12-16T02:00:00.000Z', "You've hit your Opus limit · resets 11pm (America/New_York)", { rateLimitType: 'seven_day_opus', resetsAt: 1797393600 }),
  ]);
  assert.deepEqual(hits, []);
});

test('a limit message with an odd reset time does not cost the rest of the log', async () => {
  const { messages, hits } = await parse([
    said(), limit('2026-05-11T18:00:00.000Z', "You've hit your 5-hour limit · resets 4pm (America/New_York)", { rateLimitType: 'five_hour', resetsAt: '2026-05-11T20:00:00Z' }), said(),
  ]);
  assert.equal(messages.length, 2);
  assert.deepEqual(hits.map(hit => hit.resetsAt), ['2026-05-11T20:00:00.000Z']);
});
