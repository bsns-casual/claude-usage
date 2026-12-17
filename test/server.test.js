import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../src/server.js';
import { loadReadings } from '../src/readings.js';

const tempDir = () => mkdtempSync(join(tmpdir(), 'usage-server-'));
const bin = new URL('../bin/usage.js', import.meta.url).pathname;
const open = [];
after(() => open.forEach(stop => stop()));

async function start(options = {}) {
  const root = tempDir();
  const webDir = join(root, 'web');
  mkdirSync(webDir);
  writeFileSync(join(webDir, 'index.html'), '<!doctype html><title>Usage</title>');
  writeFileSync(join(webDir, 'notes.secret'), 'not for serving');
  writeFileSync(join(root, 'package.json'), '{"outside":true}');
  const server = createServer({ dataDir: join(root, 'data'), port: 0, webDir, getAccount: () => null, importer: { busy: false, run: async () => ({}) }, ...options });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  open.push(() => server.close());
  return { port: server.address().port, dataDir: join(root, 'data') };
}

// Plain http, so a path is sent exactly as written.
function ask(port, { method = 'GET', path = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port, method, path, headers: { Host: `localhost:${port}`, ...headers } }, response => {
      let text = '';
      response.setEncoding('utf8').on('data', chunk => text += chunk).on('end', () =>
        resolve({ code: response.statusCode, headers: response.headers, text }));
    });
    request.on('error', reject);
    request.end(body);
  });
}

test('serves the page and its status', async () => {
  const { port } = await start();
  const page = await ask(port);
  assert.equal(page.code, 200);
  assert.match(page.headers['content-type'], /^text\/html/);
  const status = await ask(port, { path: '/api/status' });
  assert.deepEqual(JSON.parse(status.text), { state: 'waiting', lastOkAt: null, message: null });
});

test('refuses a foreign Host header', async () => {
  const { port } = await start();
  assert.equal((await ask(port, { path: '/api/status', headers: { Host: 'evil.test' } })).code, 403);
  assert.equal((await ask(port, { path: '/', headers: { Host: `evil.test:${port}` } })).code, 403);
});

test('refuses a write without our Origin', async () => {
  const { port } = await start();
  const post = headers => ask(port, { method: 'POST', path: '/api/nothing', headers });
  assert.equal((await post({ Origin: 'https://evil.test' })).code, 403);
  assert.equal((await post({})).code, 403);
  assert.equal((await post({ Origin: `http://localhost:${port}` })).code, 404);
  assert.equal((await post({ Origin: `http://127.0.0.1:${port}` })).code, 404);
});

test('refuses path tricks', async () => {
  const { port } = await start();
  for (const path of ['/../package.json', '/%2e%2e/package.json', '/..%2fpackage.json', '/%00', '/%', '//etc/passwd', '/notes.secret']) {
    assert.equal((await ask(port, { path })).code, 404, path);
  }
});

test('refuses a body over 1 MB', async () => {
  const { port } = await start();
  const headers = { Origin: `http://localhost:${port}` };
  assert.equal((await ask(port, { method: 'PUT', path: '/api/nothing', headers, body: 'x'.repeat(1024 * 1024 + 1) })).code, 413);
});

test('sends a strict content policy', async () => {
  const { port } = await start();
  const { headers } = await ask(port);
  assert.match(headers['content-security-policy'], /^default-src 'self'/);
  assert.equal(headers['x-content-type-options'], 'nosniff');
});

test('the page can ask for an import', async () => {
  const { port } = await start({ importer: { busy: false, run: async () => ({ files: 1, added: 2, updated: 0 }) } });
  const answer = await ask(port, { method: 'POST', path: '/api/import-logs', headers: { Origin: `http://localhost:${port}` } });
  assert.deepEqual(JSON.parse(answer.text), { files: 1, added: 2, updated: 0 });
});

test('data from an empty folder is empty and waiting', async () => {
  const { port } = await start();
  const data = JSON.parse((await ask(port, { path: '/api/data' })).text);
  assert.deepEqual(Object.keys(data), ['plan', 'status', 'recordedFrom', 'budget', 'cycles', 'weeks', 'groups', 'projects', 'unknownModels', 'importing', 'friend']);
  assert.deepEqual([data.plan, data.status.state, data.recordedFrom, data.importing, data.friend], [null, 'waiting', null, false, null]);
  assert.deepEqual([data.cycles, data.weeks, data.projects, data.unknownModels], [[], [], [], []]);
  assert.equal(data.groups.groups.length, 1);
});

test('data lists projects by tokens, and models it has no price for', async () => {
  const { port, dataDir } = await start({ getAccount: () => ({ plan: 'Pro', signInEnds: null }) });
  const m = (id, project, out, model = 'claude-opus-5-5') =>
    JSON.stringify({ id, t: '2026-12-16T15:00:00.000Z', model, in: 0, cw5: 0, cw1: 0, cr: 0, out, project });
  mkdirSync(dataDir);
  writeFileSync(join(dataDir, 'messages.jsonl'), [m('a', 'notes', 5), m('b', 'garden', 9), m('c', 'notes', 2, 'claude-opus-7')].join('\n'));
  const data = JSON.parse((await ask(port, { path: '/api/data' })).text);
  assert.equal(data.plan, 'Pro');
  assert.equal(data.cycles.length, 1);
  assert.deepEqual(data.projects, [{ name: 'garden', tokens: 9 }, { name: 'notes', tokens: 7 }]);
  assert.deepEqual(data.unknownModels, [{ model: 'claude-opus-7', pricedAs: 'claude-opus-5-5' }]);
});

test('groups can be saved, and a bad value is refused', async () => {
  const { port } = await start();
  const put = body => ask(port, { method: 'PUT', path: '/api/groups', headers: { Origin: `http://localhost:${port}` }, body });
  const groups = { groups: [{ id: 'general', name: 'Other', color: '#b4b4ba' }], projects: {} };
  assert.equal((await put(JSON.stringify(groups))).code, 200);
  assert.equal((await put('{"groups":[]}')).code, 400);
  assert.equal((await put('not json')).code, 400);
  assert.deepEqual(JSON.parse((await ask(port, { path: '/api/data' })).text).groups, groups);
});

test('export holds percentages only, and waits until the plan is known', async () => {
  const { port, dataDir } = await start({ getAccount: () => ({ plan: 'Pro', signInEnds: null }) });
  mkdirSync(dataDir);
  writeFileSync(join(dataDir, 'messages.jsonl'), JSON.stringify(
    { id: 'a', t: '2026-12-16T18:00:00.000Z', model: 'claude-opus-5-5', in: 0, cw5: 0, cw1: 0, cr: 0, out: 1e6, project: 'secret-client' }));
  assert.deepEqual(JSON.parse((await ask(port, { path: '/api/export' })).text),
    { version: 1, plan: 'Pro', recorded_from: null, days: { '2026-12-16': [50] } });
  const other = await start();
  assert.equal((await ask(other.port, { path: '/api/export' })).code, 409);
});

test('a friend can be added and removed, and a bad file is refused', async () => {
  const { port } = await start();
  const send = (method, value) => ask(port, { method, path: '/api/friend', headers: { Origin: `http://localhost:${port}` }, body: JSON.stringify(value) });
  const friend = async () => JSON.parse((await ask(port, { path: '/api/data' })).text).friend;
  const alex = { label: 'Alex', data: { version: 1, plan: 'Max', recorded_from: null, days: { '2026-12-15': [51, 100] } } };
  const bad = await send('PUT', { label: 'Alex', data: { version: 1 } });
  assert.deepEqual([bad.code, JSON.parse(bad.text)], [400, { error: 'Not a usage file' }]);
  assert.equal(await friend(), null);
  assert.equal((await send('PUT', alex)).code, 200);
  assert.deepEqual(await friend(), alex);
  assert.equal((await send('DELETE')).code, 200);
  assert.equal(await friend(), null);
});

// The real program, with a stand-in for claude.
function fakeClaude(root, { signedIn = true } = {}) {
  const path = join(root, 'claude');
  const report = JSON.stringify({ type: 'assistant', usage_report: { rate_limits: { limits: signedIn ? [
    { kind: 'session', percent: 14, resets_at: '2026-12-17T18:20:00+00:00' },
    { kind: 'weekly_all', percent: 18, resets_at: '2026-12-18T04:00:00+00:00' },
  ] : null } } });
  const account = JSON.stringify(signedIn ? { loggedIn: true, email: 'a@b.test', subscriptionType: 'pro' } : { loggedIn: false });
  writeFileSync(path, `#!/bin/sh\necho ran >> '${root}/runs'\nif [ "$1" = auth ]; then echo '${account}'; else echo '${report}'; fi\n`);
  chmodSync(path, 0o755);
  return path;
}

function serve(root, port, script = bin) {
  const child = spawn(process.execPath, [script, 'serve'], { env: {
    PATH: process.env.PATH, HOME: root, USAGE_DATA_DIR: join(root, 'data'), USAGE_PORT: String(port),
    USAGE_READ_EVERY_MS: '200', USAGE_CLAUDE_PATH: join(root, 'claude'),
  } });
  child.output = '';
  child.stdout.on('data', chunk => child.output += chunk);
  child.stderr.on('data', chunk => child.output += chunk);
  open.push(() => child.kill());
  return child;
}

async function until(check) {
  for (let i = 0; i < 100; i++) {
    const value = await check();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('gave up waiting');
}

async function freePort() {
  const server = http.createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  server.close();
  await once(server, 'close');
  return port;
}

test('a second copy exits without reading', async () => {
  const { port } = await start();
  const root = tempDir();
  fakeClaude(root);
  const child = serve(root, port);
  const [code] = await once(child, 'exit');
  assert.equal(code, 1);
  assert.match(child.output, new RegExp(`Already running on port ${port}`));
  assert.equal(existsSync(join(root, 'runs')), false);
  assert.equal(existsSync(join(root, 'data', 'readings.jsonl')), false);
});

test('serve takes readings one after another and keeps only the plan', async () => {
  const root = tempDir();
  fakeClaude(root);
  const port = await freePort();
  const child = serve(root, port);
  const readings = await until(async () => {
    const found = await loadReadings(join(root, 'data'));
    return found.length >= 3 && found;
  });
  assert.ok(readings.every(reading => reading.ok && reading.session.percent === 14));
  assert.deepEqual(await until(() => {
    try { return JSON.parse(readFileSync(join(root, 'data', 'account.json'), 'utf8')); } catch { return null; }
  }), { plan: 'Pro' });
  assert.equal(JSON.parse((await ask(port, { path: '/api/status' })).text).state, 'ok');
  assert.equal(execFileSync('/bin/ps', ['-o', 'comm=', '-p', child.pid], { encoding: 'utf8' }).trim(), 'Claude Usage');
});

test('a new version takes over by itself', async () => {
  const root = tempDir();
  fakeClaude(root);
  const { pathname: project } = new URL('..', import.meta.url);
  const link = join(root, 'current');
  symlinkSync(project, link);
  const port = await freePort();
  const child = serve(root, port, join(link, 'bin', 'usage.js'));
  // An update in progress, from the very first moment: the old one is gone and the new one isn't there yet.
  await once(child.stdout, 'data');
  rmSync(link);
  await new Promise(resolve => setTimeout(resolve, 500));
  assert.equal(child.exitCode, null);
  const next = join(root, 'next', 'bin');
  mkdirSync(next, { recursive: true });
  writeFileSync(join(next, 'usage.js'), '');
  symlinkSync(join(root, 'next'), link);
  await until(() => child.exitCode !== null);
  assert.equal(child.exitCode, 1); // macOS starts it again after anything but 0
  assert.match(child.output, /New version/);
});

test('signing out shows a warning, adds no 0%, and keeps the plan', async () => {
  const root = tempDir();
  fakeClaude(root, { signedIn: false });
  mkdirSync(join(root, 'data'));
  writeFileSync(join(root, 'data', 'account.json'), '{"plan":"Pro"}');
  const port = await freePort();
  serve(root, port);
  await until(async () => (await loadReadings(join(root, 'data'))).length >= 3);
  const status = JSON.parse((await ask(port, { path: '/api/status' })).text);
  assert.deepEqual([status.state, status.message], ['failing', 'Signed out. Run claude auth login']);
  assert.ok((await loadReadings(join(root, 'data'))).every(reading => !reading.ok && !('session' in reading)));
  assert.equal(readFileSync(join(root, 'data', 'account.json'), 'utf8').trim(), '{"plan":"Pro"}');
});

test('a reading that cannot be saved turns the status red', async () => {
  const root = tempDir();
  fakeClaude(root);
  mkdirSync(join(root, 'data'));
  const file = join(root, 'data', 'readings.jsonl');
  writeFileSync(file, '{"at":"2026-12-17T06:00:00.000Z","ok":true,"session":null,"weekly":null}\n');
  chmodSync(file, 0o444);
  const port = await freePort();
  serve(root, port);
  const status = await until(async () => {
    const answer = await ask(port, { path: '/api/status' }).then(({ text }) => JSON.parse(text), () => null);
    return answer?.state === 'failing' && answer;
  });
  assert.deepEqual(status, { state: 'failing', lastOkAt: '2026-12-17T06:00:00.000Z', message: "Can't save readings. Check disk space" });
  assert.equal(JSON.parse((await ask(port, { path: '/api/data' })).text).status.state, 'failing');
});

const usage = (root, port, ...args) => new Promise(resolve => {
  const child = spawn(process.execPath, [bin, ...args], { env: { PATH: process.env.PATH, HOME: root, USAGE_PORT: String(port), USAGE_DATA_DIR: join(root, 'data') } });
  let out = '';
  child.stdout.on('data', chunk => out += chunk);
  child.stderr.on('data', chunk => out += chunk);
  child.on('close', code => resolve({ code, out }));
});

test('show prints the running program\'s numbers, without color when piped', async () => {
  const root = tempDir();
  fakeClaude(root);
  const port = await freePort();
  serve(root, port);
  await until(async () => (await loadReadings(join(root, 'data'))).length >= 1);
  for (const command of ['show', 'watch']) { // with no terminal to take over, watch prints once
    const { code, out } = await usage(root, port, command);
    assert.equal(code, 0);
    assert.match(out, /^Claude Usage /);
    assert.match(out, /Last reading just now/);
    assert.ok(!out.includes('\x1b'));
  }
});

test('show says how to start it when nothing is running', async () => {
  const { code, out } = await usage(tempDir(), await freePort(), 'show');
  assert.equal(code, 1);
  assert.match(out, /Not running[^]*claude-usage start/);
});
