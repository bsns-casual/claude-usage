import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTuner, readTokens, writeTokens } from './server.js';
import { ALWAYS, GROUPS, HINTS, isValid, TOKENS } from './tokens.js';

const web = new URL('../../web/', import.meta.url).pathname;
const css = readFileSync(join(web, 'tokens.css'), 'utf8');
const open = [];
after(() => open.forEach(stop => stop()));

test('the panel offers every token, and each one is used', () => {
  const tokens = readTokens(css);
  assert.deepEqual(TOKENS.map(token => token.name).sort(), [...tokens.keys()].sort());
  const read = name => readFileSync(join(web, name), 'utf8');
  const inCode = new Set([...(read('cell.js') + read('zoom.js')).matchAll(/(?:text|number)\('([a-z-]+)'\)|getPropertyValue\('--([a-z-]+)'\)/g)].map(found => found[1] ?? found[2]));
  const inStyle = read('style.css') + read('charts.js');
  for (const { name } of TOKENS) assert.ok(inStyle.includes(`var(--${name}`) || inCode.has(name), name);
  for (const token of TOKENS) assert.ok(isValid(token, tokens.get(token.name)), `${token.name}: ${tokens.get(token.name)}`);
});

test('every part a token points at is plain CSS', () => {
  for (const { title, tokens } of GROUPS) for (const { name, at } of tokens) assert.match(at, /^[a-z0-9#., :[\]=*"-]+$/i, `${title} ${name}`);
});

test('every hint belongs to a token', () => {
  for (const name of [...Object.keys(HINTS), ...ALWAYS]) assert.ok(TOKENS.some(token => token.name === name), name);
  for (const name of ALWAYS) assert.ok(HINTS[name], name);
});

test('saving changes values and leaves the rest of the file alone', () => {
  const next = writeTokens(css, { empty: '#222222', 'cell-radius': '0px' });
  assert.equal(readTokens(next).get('empty'), '#222222');
  assert.equal(readTokens(next).get('cell-radius'), '0px');
  assert.equal(next.replace('--empty: #222222', '--empty: #161618').replace('--cell-radius: 0px', '--cell-radius: 3px'), css);
  assert.equal(writeTokens(css, {}), css);
});

test('only values the panel could have made are accepted', () => {
  const token = name => TOKENS.find(one => one.name === name);
  for (const [name, value, ok] of [
    ['empty', '#1c1c1e', true], ['empty', 'red', false], ['empty', '#1c1c1e; } body { display: none', false], ['empty', 7, false],
    ['cell-radius', '2px', true], ['cell-radius', '2', false], ['cell-radius', '999px', false], ['cell-radius', '3px;', false],
    ['faded', '0.45', true], ['faded', '0.45px', false], ['zoom-width', '75vw', true], ['zoom-width', '75px', false],
    ['slide-ease', 'linear', true], ['slide-ease', 'url(x)', false],
  ]) assert.equal(isValid(token(name), value), ok, `${name} ${value}`);
});

async function start() {
  const dir = mkdtempSync(join(tmpdir(), 'usage-tune-'));
  cpSync(web, join(dir, 'web'), { recursive: true });
  // Stands in for the running program.
  const program = http.createServer((request, response) => {
    let body = '';
    request.on('data', chunk => body += chunk).on('end', () => {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify({ method: request.method, url: request.url, host: request.headers.host, origin: request.headers.origin, body }));
    });
  }).listen(0, '127.0.0.1');
  await once(program, 'listening');
  const server = createTuner({ webDir: join(dir, 'web'), versionsFile: join(dir, 'versions.json'), programPort: program.address().port });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  open.push(() => server.close(), () => program.close());
  const { port } = server.address();
  const ask = async (path, { method = 'GET', body, origin = `http://localhost:${port}`, host } = {}) => new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port, path, method, headers: { Host: host ?? `localhost:${port}`, ...(origin && { Origin: origin }) } }, response => {
      let text = '';
      response.on('data', chunk => text += chunk).on('end', () => resolve({ code: response.statusCode, text, json: () => JSON.parse(text), headers: response.headers }));
    });
    request.on('error', reject).end(body);
  });
  return { ask, dir, programPort: program.address().port, saved: () => readTokens(readFileSync(join(dir, 'web', 'tokens.css'), 'utf8')) };
}

test('serves the real page with the panel added, and the files as they are', async () => {
  const { ask } = await start();
  const page = await ask('/');
  assert.match(page.text, /<title>Claude Usage<\/title>/);
  assert.match(page.text, /src="\/tune\/panel\.js"/);
  assert.equal((await ask('/style.css')).text, readFileSync(join(web, 'style.css'), 'utf8'));
  assert.equal((await ask('/tune/tokens.js')).code, 200);
  for (const path of ['/tune/server.js', '/tune/../../package.json', '/../package.json']) assert.equal((await ask(path)).code, 404, path);
});

test('passes data requests on to the running program', async () => {
  const { ask, programPort } = await start();
  assert.deepEqual((await ask('/api/data')).json(), { method: 'GET', url: '/api/data', host: `localhost:${programPort}`, body: '' });
  const put = (await ask('/api/groups', { method: 'PUT', body: '{"a":1}' })).json();
  assert.deepEqual([put.method, put.origin, put.body], ['PUT', `http://localhost:${programPort}`, '{"a":1}']);
});

test('saves new defaults, and refuses anything odd without touching the file', async () => {
  const { ask, saved } = await start();
  assert.equal((await ask('/tune/state')).json().values.empty, '#161618');
  assert.equal((await ask('/tune/save', { method: 'PUT', body: '{"empty":"#202024","cell-gap":"3px"}' })).code, 200);
  assert.deepEqual([saved().get('empty'), saved().get('cell-gap')], ['#202024', '3px']);
  for (const body of ['{"empty":"red"}', '{"nope":"#202024"}', '[]', 'null', 'x', '{"empty":"#111111","cell-gap":"3"}']) {
    assert.equal((await ask('/tune/save', { method: 'PUT', body })).code, 400, body);
  }
  assert.equal(saved().get('empty'), '#202024');
});

test('keeps named versions', async () => {
  const { ask, dir } = await start();
  const versions = [{ name: 'Softer', values: { empty: '#202024' } }];
  assert.deepEqual((await ask('/tune/state')).json().versions, []);
  assert.equal((await ask('/tune/versions', { method: 'PUT', body: JSON.stringify(versions) })).code, 200);
  assert.deepEqual((await ask('/tune/state')).json().versions, versions);
  for (const bad of [[{ name: '', values: {} }], [{ name: 'x'.repeat(41), values: {} }], [{ name: 'A', values: { empty: 'red' } }], {}]) {
    assert.equal((await ask('/tune/versions', { method: 'PUT', body: JSON.stringify(bad) })).code, 400);
  }
  assert.ok(existsSync(join(dir, 'versions.json')));
  assert.ok(!readdirSync(dir).some(name => name.endsWith('.tmp')));
});

test('versions kept before a setting was dropped still load, without it', async () => {
  const { ask, dir } = await start();
  writeFileSync(join(dir, 'versions.json'), JSON.stringify([
    { name: 'No Card', values: { page: '#28282a', card: '#28282a', 'pill-gap': '2px', 'hour-height': '9999px' } },
    { name: 'Newer', values: { page: '#101010' } },
  ]));
  assert.deepEqual((await ask('/tune/state')).json().versions, [{ name: 'No Card', values: { page: '#28282a' } }, { name: 'Newer', values: { page: '#101010' } }]);
});

test('refuses other sites', async () => {
  const { ask, saved } = await start();
  assert.equal((await ask('/', { host: 'evil.test' })).code, 403);
  for (const origin of ['https://evil.test', null]) {
    assert.equal((await ask('/tune/save', { method: 'PUT', body: '{"empty":"#202024"}', origin })).code, 403);
  }
  assert.equal(saved().get('empty'), '#161618');
});

test('says so when the program is not running', async () => {
  const server = createTuner({ webDir: web, versionsFile: '/nowhere/versions.json', programPort: 1 });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  open.push(() => server.close());
  const { port } = server.address();
  const response = await fetch(`http://localhost:${port}/api/data`);
  assert.equal(response.status, 502);
});
