import { readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

// A worktree's .git is a file pointing back into the main repository.
function repositoryAt(dir) {
  const git = join(dir, '.git');
  let stat;
  try { stat = statSync(git); } catch { return null; }
  if (stat.isDirectory()) return basename(dir);
  let target;
  try { target = /^gitdir:\s*(.+)$/m.exec(readFileSync(git, 'utf8'))?.[1].trim(); } catch { /* unreadable */ }
  const main = target && /^(.*)\/\.git\/worktrees\/[^/]+\/?$/.exec(resolve(dir, target))?.[1];
  return basename(main || dir);
}

// Homebrew, plugins and other tools are repositories too. Work happens in plain folders
// under home, or on another disk.
function mayHoldWork(path, home) {
  if (path.startsWith('/Volumes/')) return true;
  if (!path.startsWith(home + sep)) return false;
  const top = relative(home, path).split(sep)[0];
  return !top.startsWith('.') && top !== 'Library';
}

// Returns a function that turns a file path into the name of the repository it's in, or null.
export function makeProjectFinder({ home }) {
  const known = new Map();
  function look(dir) {
    if (dir === home || dir === dirname(dir)) return null;
    if (!known.has(dir)) known.set(dir, repositoryAt(dir) ?? look(dirname(dir)));
    return known.get(dir);
  }
  return path => {
    const full = path === '~' || path.startsWith('~/') ? join(home, path.slice(1)) : path;
    if (!full.startsWith('/')) return null;
    const clean = resolve(full);
    return mayHoldWork(clean, home) ? look(clean) : null;
  };
}

const PATHS = /(?<=^|[\s=(<>])(?:"(~?\/[^"]*)"|'(~?\/[^']*)'|(~?\/[^\s"'`;|&<>()]*))/g;

// Absolute and ~/ paths written in a shell command, in order.
export function pathsIn(command) {
  const text = command.replace(/\$\{?HOME\}?(?=\/)/g, '~');
  return [...text.matchAll(PATHS)].map(match => match[1] ?? match[2] ?? match[3]);
}
