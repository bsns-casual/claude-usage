import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, mkdir, rm, rmdir, writeFile } from 'node:fs/promises';
import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';
import { getAccount } from './claude.js';
import { NAME } from './config.js';

const LABEL = 'local.usage.dashboard';
const agentsDir = join(homedir(), 'Library', 'LaunchAgents');
const plistFile = join(agentsDir, `${LABEL}.plist`);
const domain = `gui/${userInfo().uid}`;

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
const string = text => `<string>${text.replace(/[&<>"']/g, c => ENTITIES[c])}</string>`;

// macOS lists a background item by the name of the file it starts. So it starts this, saved under
// our own name, and this becomes Node. If the program has been deleted, it ends with 0, which macOS
// doesn't restart.
export const LAUNCHER = '#!/bin/sh\n[ -e "$2" ] || exit 0\nexec "$@"\n';

export function plist({ launcher, node, script, claude, logDir }) {
  const log = string(join(logDir, 'usage.log'));
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>${string(LABEL)}
  <key>ProgramArguments</key>
  <array>${string(launcher)}${string(node)}${string(script)}${string('serve')}</array>
  <key>EnvironmentVariables</key>
  <dict><key>USAGE_CLAUDE_PATH</key>${string(claude)}</dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>60</integer>
  <key>StandardOutPath</key>${log}
  <key>StandardErrorPath</key>${log}
</dict>
</plist>
`;
}

const launchctl = (...args) => new Promise(resolve =>
  execFile('/bin/launchctl', args, (error, stdout, stderr) => resolve({ ok: !error, message: stderr.trim() })));

async function shutDown() {
  await launchctl('bootout', `${domain}/${LABEL}`);
  // bootout returns before the program is gone, and starting too soon fails.
  for (let i = 0; i < 50 && (await launchctl('print', `${domain}/${LABEL}`)).ok; i++) {
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}

// What has to be sorted out first, or null when it's ready to start.
export async function missing({ claude }) {
  if (!claude) return "Claude Code isn't installed for the command line. See https://claude.com/claude-code";
  const { signedIn } = await getAccount({ claudePath: claude });
  return signedIn ? null : "Claude Code isn't signed in. Run this, then try again:\n\n  claude auth login\n";
}

export async function start({ node, script, claude, dataDir }) {
  await mkdir(agentsDir, { recursive: true });
  await mkdir(dataDir, { recursive: true });
  await shutDown();
  const launcher = join(dataDir, NAME);
  await writeFile(launcher, LAUNCHER);
  await chmod(launcher, 0o755);
  await writeFile(plistFile, plist({ launcher, node, script, claude, logDir: dataDir }));
  const { ok, message } = await launchctl('bootstrap', domain, plistFile);
  if (!ok) throw new Error(`macOS refused to start it: ${message}`);
}

export async function stop({ dataDir }) {
  const running = existsSync(plistFile);
  await shutDown();
  await rm(plistFile, { force: true });
  await rm(join(dataDir, NAME), { force: true });
  return running;
}

// Every file this program saves.
const OURS = [
  'readings.jsonl', 'messages.jsonl', 'hits.jsonl', 'imported.json', 'account.json', 'groups.json',
  'friend.json', 'usage.log', NAME,
];

// Deletes those by name and then the folder if that leaves it empty, so nothing else can go with them.
export async function deleteData({ dataDir, logsDir }) {
  for (const name of OURS) {
    await rm(join(dataDir, name), { force: true });
    await rm(join(dataDir, `${name}.tmp`), { force: true });
  }
  // Claude Code makes a folder for every place it's run from. Ours stays empty.
  const claudes = join(logsDir, dataDir.replace(/[^a-zA-Z0-9]/g, '-'));
  for (const folder of [dataDir, join(claudes, 'memory'), claudes]) {
    await rmdir(folder).catch(error => {
      if (!['ENOENT', 'ENOTEMPTY'].includes(error.code)) throw error;
    });
  }
}
