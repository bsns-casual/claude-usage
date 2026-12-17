import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { deleteData, LAUNCHER, missing, plist } from '../src/agent.js';

const paths = { launcher: '/x/data/Claude Usage', node: '/opt/homebrew/bin/node', script: '/x/bin/usage.js', claude: '/opt/homebrew/bin/claude', logDir: '/x' };
const read = text => JSON.parse(execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', '-'], { input: text }));

test('plist uses the paths it was given', () => {
  const p = plist(paths);
  for (const s of ['local.usage.dashboard', '/opt/homebrew/bin/node', 'RunAtLoad', 'KeepAlive', 'USAGE_CLAUDE_PATH']) assert.ok(p.includes(s));
});

test('macOS can read the plist, and it says what we meant', () => {
  const p = read(plist(paths));
  assert.deepEqual(p.ProgramArguments, ['/x/data/Claude Usage', '/opt/homebrew/bin/node', '/x/bin/usage.js', 'serve']);
  assert.deepEqual(p.EnvironmentVariables, { USAGE_CLAUDE_PATH: '/opt/homebrew/bin/claude' });
  assert.deepEqual([p.Label, p.RunAtLoad, p.ThrottleInterval], ['local.usage.dashboard', true, 60]);
});

test('odd characters in a path survive', () =>
  assert.equal(read(plist({ ...paths, script: '/x/R&D <new> "a"/usage.js' })).ProgramArguments[2], '/x/R&D <new> "a"/usage.js'));

function launcher() {
  const file = join(mkdtempSync(join(tmpdir(), 'usage-agent-')), 'Claude Usage');
  writeFileSync(file, LAUNCHER);
  chmodSync(file, 0o755);
  return file;
}

test('macOS starts a file with our name, which hands over to Node and keeps every argument whole', () => {
  const file = launcher();
  const script = join(dirname(file), 'a script.cjs');
  writeFileSync(script, 'console.log(JSON.stringify(process.argv.slice(2)))');
  assert.deepEqual(JSON.parse(execFileSync(file, [process.execPath, script, 'a b', '$HOME', '"c"'], { encoding: 'utf8' })), ['a b', '$HOME', '"c"']);
});

test('once the program has been removed, it ends quietly and is not started again', () => {
  assert.equal(execFileSync(launcher(), [process.execPath, '/nowhere/usage.js', 'serve'], { encoding: 'utf8' }), '');
  assert.deepEqual(read(plist(paths)).KeepAlive, { SuccessfulExit: false });
});

function fakeClaude(answer) {
  const file = join(mkdtempSync(join(tmpdir(), 'usage-agent-')), 'claude');
  writeFileSync(file, `#!/bin/sh\necho '${answer}'\n`);
  chmodSync(file, 0o755);
  return file;
}

test('says what is missing before setting anything up', async () => {
  assert.match(await missing({ claude: null }), /Claude Code isn't installed/);
  assert.match(await missing({ claude: fakeClaude('{"loggedIn":false}') }), /claude auth login/);
  assert.equal(await missing({ claude: fakeClaude('{"loggedIn":true}') }), null);
});

// A data folder with everything the program saves, and the empty folder Claude Code makes for it.
function savedData() {
  const root = mkdtempSync(join(tmpdir(), 'usage-agent-'));
  const dataDir = join(root, 'Some Folder', 'Usage');
  const logsDir = join(root, 'projects');
  const left = join(logsDir, dataDir.replace(/[^a-zA-Z0-9]/g, '-'));
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(join(left, 'memory'), { recursive: true });
  for (const name of ['readings.jsonl', 'messages.jsonl', 'messages.jsonl.tmp', 'hits.jsonl', 'imported.json',
    'account.json', 'groups.json', 'friend.json', 'usage.log', 'Claude Usage']) writeFileSync(join(dataDir, name), 'x');
  return { dataDir, logsDir, left };
}

test('uninstalling leaves nothing behind', async () => {
  const { dataDir, logsDir, left } = savedData();
  await deleteData({ dataDir, logsDir });
  assert.equal(existsSync(dataDir), false);
  assert.equal(existsSync(left), false);
  assert.equal(existsSync(logsDir), true);
  await deleteData({ dataDir, logsDir }); // nothing left to delete is fine
});

test("uninstalling never touches a file that isn't ours", async () => {
  const { dataDir, logsDir, left } = savedData();
  writeFileSync(join(dataDir, 'holiday.jpg'), 'x');
  writeFileSync(join(left, 'session.jsonl'), 'x');
  await deleteData({ dataDir, logsDir });
  assert.deepEqual(readdirSync(dataDir), ['holiday.jpg']);
  assert.ok(existsSync(join(left, 'session.jsonl')));
});

const run = (...args) => spawnSync(process.execPath, [new URL('../bin/usage.js', import.meta.url).pathname, ...args], { encoding: 'utf8' });

test('uninstall does nothing without a yes', () => {
  const { dataDir } = savedData();
  for (const input of ['no\n', '\n', '']) {
    const { status, stdout } = spawnSync(process.execPath, [new URL('../bin/usage.js', import.meta.url).pathname, 'uninstall'],
      { encoding: 'utf8', input, env: { ...process.env, USAGE_DATA_DIR: dataDir } });
    assert.equal(status, 0);
    assert.match(stdout, /can't be undone/);
    assert.match(stdout, /Nothing was deleted/);
  }
  assert.equal(readdirSync(dataDir).length, 10);
});

test('the command explains itself', () => {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(run('--version').stdout, `claude-usage ${version}\n`);
  const help = run();
  assert.equal(help.status, 1);
  for (const word of ['start', 'stop', 'show', 'watch', 'uninstall']) assert.match(help.stderr, new RegExp(`claude-usage ${word} `));
});
