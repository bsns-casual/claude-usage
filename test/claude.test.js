import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseUsage, takeReading, getAccount } from '../src/claude.js';

const line = limits => JSON.stringify({ type: 'assistant', usage_report: { session: {}, rate_limits: limits && { limits } } });
const session = { kind: 'session', percent: 14, resets_at: '2026-12-17T18:20:00+00:00' };
const weekly = { kind: 'weekly_all', percent: 18, resets_at: '2026-12-18T04:00:00+00:00' };
const at = '2026-12-17T14:53:36.000Z';
const good = {
  at, ok: true,
  session: { percent: 14, resetsAt: '2026-12-17T18:20:00.000Z' },
  weekly: { percent: 18, resetsAt: '2026-12-18T04:00:00.000Z' },
};

test('reads both limits', () =>
  assert.deepEqual(parseUsage('{"type":"system"}\n' + line([session, weekly]), at), good));

test('no 5-hour row is a good reading with no cycle', () => {
  assert.equal(parseUsage(line([weekly]), at).ok, true);
  assert.equal(parseUsage(line([weekly]), at).session, null);
});

test('a row with no reset time is no cycle', () =>
  assert.equal(parseUsage(line([{ ...session, percent: 0, resets_at: null }, weekly]), at).session, null));

test('missing report is a failure, not zero', () =>
  assert.deepEqual(parseUsage('{"type":"result"}', at), { at, ok: false, reason: 'format' }));

test('null limits is a failure', () => assert.equal(parseUsage(line(null), at).ok, false));

test('a report with empty limits, as when offline, is no reading rather than a changed format', () => {
  const offline = JSON.stringify({ type: 'assistant', usage_report: { rate_limits: { limits: null } } });
  assert.deepEqual(parseUsage(offline, at), { at, ok: false, reason: 'failed' });
});

test('a percent that is not a number is a failure', () =>
  assert.equal(parseUsage(line([{ ...session, percent: '14' }]), at).ok, false));

test('a reset time that is not a date is a failure', () =>
  assert.equal(parseUsage(line([{ ...session, resets_at: 'soon' }]), at).ok, false));

test('a report with neither limit is a failure, so a renamed row gets noticed', () =>
  assert.equal(parseUsage(line([{ ...session, kind: 'five_hour_window' }]), at).ok, false));

test('lines that are not JSON are skipped', () =>
  assert.deepEqual(parseUsage('Warning: something\n' + line([session, weekly]) + '\n{"cut', at), good));

// A stand-in for the claude program: a shell script that answers the way the test needs.
function fakeClaude(body) {
  const path = join(mkdtempSync(join(tmpdir(), 'usage-claude-')), 'claude');
  writeFileSync(path, '#!/bin/sh\n' + body);
  chmodSync(path, 0o755);
  return path;
}
const report = `cat <<'EOF'\n${line([session, weekly])}\nEOF\n`;
const cwd = tmpdir();

test('takes a reading from Claude Code', async () =>
  assert.deepEqual(await takeReading({ claudePath: fakeClaude(report), cwd, at }), good));

test('asks for usage only, with no settings and no saved session', async () => {
  const want = '-p|/usage|--output-format|stream-json|--verbose|--no-session-persistence|--setting-sources||';
  const claudePath = fakeClaude(`got=$(printf '%s|' "$@")\nif [ "$got" = "${want}" ]; then\n${report}fi\n`);
  assert.deepEqual(await takeReading({ claudePath, cwd, at }), good);
});

test('passes on nothing from our own environment but home, user and path', async () => {
  process.env.ANTHROPIC_API_KEY = 'not-a-key';
  try {
    const claudePath = fakeClaude(`if [ -z "$ANTHROPIC_API_KEY" ] && [ -n "$HOME" ]; then\n${report}fi\n`);
    assert.deepEqual(await takeReading({ claudePath, cwd, at }), good);
  } finally {
    delete process.env.ANTHROPIC_API_KEY;
  }
});

test('gives up on a slow answer', async () =>
  assert.deepEqual(await takeReading({ claudePath: fakeClaude('exec sleep 5\n'), cwd, at, timeoutMs: 200 }),
    { at, ok: false, reason: 'timeout' }));

test('says when signed out', async () => {
  const claudePath = fakeClaude(`if [ "$1" = auth ]; then echo '{"loggedIn":false}'; exit 1; fi\necho '{"type":"result"}'\n`);
  assert.deepEqual(await takeReading({ claudePath, cwd, at }), { at, ok: false, reason: 'signed-out' });
});

test('signed in with no report means the format changed', async () => {
  const claudePath = fakeClaude(`if [ "$1" = auth ]; then echo '{"loggedIn":true}'; exit 0; fi\necho '{"type":"result"}'\n`);
  assert.deepEqual(await takeReading({ claudePath, cwd, at }), { at, ok: false, reason: 'format' });
});

test('signed in with an error exit is a failure', async () => {
  const claudePath = fakeClaude(`if [ "$1" = auth ]; then echo '{"loggedIn":true}'; exit 0; fi\nexit 3\n`);
  assert.deepEqual(await takeReading({ claudePath, cwd, at }), { at, ok: false, reason: 'failed' });
});

test('says when Claude Code is not there', async () =>
  assert.deepEqual(await takeReading({ claudePath: '/nowhere/claude', cwd, at }), { at, ok: false, reason: 'not-found' }));

test('keeps only plan and sign-in end from the account', async () => {
  const claudePath = fakeClaude(`echo '{"loggedIn":true,"email":"a@b.test","orgName":"Org","subscriptionType":"pro","loginExpiresAt":"2027-01-16T12:38:21Z"}'\n`);
  assert.deepEqual(await getAccount({ claudePath }), { signedIn: true, plan: 'Pro', signInEnds: '2027-01-16T12:38:21.000Z' });
});

test('an account that cannot be read is signed out, with no plan', async () =>
  assert.deepEqual(await getAccount({ claudePath: '/nowhere/claude' }), { signedIn: false, plan: null, signInEnds: null }));
