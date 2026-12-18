import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../src/config.js';

// This repository is public, and project names stay on your Mac. So no file here may name one of your own
// projects, which this reads from your own recorded data. Test data uses made-up ones instead.
// Names that are also ordinary words here are listed, so they can be used: this repo, the organization, and
// brain, the shared repo of notes beside it.
const ORDINARY = new Set(['claude-usage', 'bsns-casual', 'brain', 'usage', 'server', 'calendar', 'claude', 'unknown', 'test', 'tests', 'src', 'web', 'docs', 'tools']);

const root = new URL('..', import.meta.url).pathname;
const messages = join(config.dataDir, 'messages.jsonl');

test('no file names one of your own projects', { skip: !existsSync(messages) && 'no recorded data on this Mac' }, () => {
  const names = new Set();
  for (const line of readFileSync(messages, 'utf8').split('\n')) {
    const project = line && JSON.parse(line).project;
    if (project && project.length >= 4 && !ORDINARY.has(project.toLowerCase())) names.add(project);
  }
  const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patterns = [...names].map(name => [name, new RegExp(`(?<![a-z0-9])${escape(name)}(?![a-z0-9])`, 'i')]);
  const found = [];
  for (const file of execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).trim().split('\n')) {
    if (file === 'LICENSE' || file.endsWith('.svg')) continue;
    readFileSync(join(root, file), 'utf8').split('\n').forEach((line, i) => {
      for (const [name, pattern] of patterns) if (pattern.test(line)) found.push(`${file}:${i + 1} names "${name}"`);
    });
  }
  assert.deepEqual(found, [], 'Use a made-up name. If it is only an ordinary word here, add it to ORDINARY.');
});
