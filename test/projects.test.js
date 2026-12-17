import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeProjectFinder, pathsIn } from '../src/projects.js';

const home = mkdtempSync(join(tmpdir(), 'usage-home-'));
const make = (...parts) => { const dir = join(home, ...parts); mkdirSync(dir, { recursive: true }); return dir; };
make('.git');
make('Developer', 'garden', '.git');
make('Developer', 'garden', 'src', 'deep');
make('.claude', 'plugins', 'some-plugin', '.git');
const worktree = make('worktrees', 'quick-fox');
writeFileSync(join(worktree, '.git'), `gitdir: ${home}/Developer/garden/.git/worktrees/quick-fox\n`);
const submodule = make('Developer', 'garden', 'vendor', 'engine');
writeFileSync(join(submodule, '.git'), 'gitdir: ../../.git/modules/engine\n');
const find = makeProjectFinder({ home });

test('a path in a repository gives its folder name', () => {
  assert.equal(find(`${home}/Developer/garden/src/deep/a.js`), 'garden');
  assert.equal(find(`${home}/Developer/garden`), 'garden');
  assert.equal(find('~/Developer/garden/src'), 'garden');
});

test('a worktree gives the main repository', () => assert.equal(find(`${worktree}/src/a.js`), 'garden'));

test('a submodule is its own project', () => assert.equal(find(`${submodule}/a.js`), 'engine'));

test('a deleted worktree inside a repository still gives the repository', () =>
  assert.equal(find(`${home}/Developer/garden/.claude/worktrees/x/a.js`), 'garden'));

test('no repository gives null', () => {
  assert.equal(find(`${home}/Documents/a.txt`), null);
  assert.equal(find('/nowhere/a.txt'), null);
  assert.equal(find('relative/a.txt'), null);
});

test('the home folder is never a project, even with a .git', () => {
  assert.equal(find(home), null);
  assert.equal(find('~'), null);
});

test('tools that happen to be repositories are not projects', () => {
  assert.equal(find(`${home}/.claude/plugins/some-plugin/SKILL.md`), null);
  assert.equal(find('/opt/homebrew/bin/node'), null);
});

test('finds paths in a command', () => {
  assert.deepEqual(pathsIn('cd ~/Developer/kitchen && ls /tmp/x'), ['~/Developer/kitchen', '/tmp/x']);
  assert.deepEqual(pathsIn('cat "/a/with space/b.txt" > /c/d; echo \'/e f/g\''), ['/a/with space/b.txt', '/c/d', '/e f/g']);
  assert.deepEqual(pathsIn('ls $HOME/Developer --out=/x/y'), ['~/Developer', '/x/y']);
  assert.deepEqual(pathsIn('echo 1/2 and a/b/c https://x.test/y'), []);
});
