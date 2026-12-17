import { homedir } from 'node:os';
import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';

// What macOS shows for the background program, instead of "node".
export const NAME = 'Claude Usage';

const home = homedir();

// The USAGE_* overrides are for tests and for trying things out on a copy.
export const config = {
  logsDir: join(home, '.claude', 'projects'),
  dataDir: process.env.USAGE_DATA_DIR || join(home, 'Library', 'Application Support', 'Usage'),
  port: Number(process.env.USAGE_PORT) || 4141,
  readEveryMs: Number(process.env.USAGE_READ_EVERY_MS) || 10 * 60 * 1000,
  importEveryMs: 60 * 60 * 1000,
};

export function findOnPath(name, path = process.env.PATH ?? '') {
  return path.split(delimiter).filter(isAbsolute).map(dir => join(dir, name)).find(file => {
    try { accessSync(file, constants.X_OK); return statSync(file).isFile(); } catch { return false; }
  }) ?? null;
}

export function findClaude() {
  return process.env.USAGE_CLAUDE_PATH || findOnPath('claude') || 'claude';
}
