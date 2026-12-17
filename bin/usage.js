#!/usr/bin/env node
import { mkdirSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { config, findClaude, findOnPath } from '../src/config.js';
import { takeReading } from '../src/claude.js';
import { deleteData, missing, start, stop } from '../src/agent.js';
import { idleVerdict, loadReadings } from '../src/readings.js';
import { serve } from '../src/serve.js';
import { importLogs, loadStore } from '../src/store.js';
import { render } from '../src/terminal.js';
import { colorFor, watch } from '../src/watch.js';

// The path as it was given. Homebrew's stays the same from one version to the next, but the real
// folder behind it doesn't.
const script = process.argv[1];

const HELP = `claude-usage start        Start recording, now and whenever you log in
claude-usage stop         Stop recording. Your data is kept
claude-usage show         Print this cycle, the week and the last seven days
claude-usage watch        The same, kept open and up to date
claude-usage uninstall    Stop, and delete everything it has saved
claude-usage read         Take one reading and print it
claude-usage import       Copy Claude Code's logs now
claude-usage idle-check   Check that readings don't start a cycle
claude-usage --version`;

// Asks the running program, so this shows exactly what the page does.
async function loadData() {
  const address = `http://localhost:${config.port}`;
  try {
    const signal = AbortSignal.timeout(5000);
    await fetch(`${address}/api/import-logs`, { method: 'POST', headers: { Origin: address }, signal });
  } catch { /* slow the first time. What's there already will do */ }
  try {
    const response = await fetch(`${address}/api/data`);
    if (response.ok) return await response.json();
  } catch { /* said below */ }
  throw new Error('Not running. Start it with:\n\n  claude-usage start\n');
}

const draw = (data, size) => render(data, { now: new Date(), color: colorFor(process.env, process.stdout), ...size });

async function answer(question) {
  process.stdout.write(question);
  for await (const line of createInterface({ input: process.stdin })) return line.trim().toLowerCase();
  return '';
}

const commands = {
  async start() {
    const claude = findOnPath('claude');
    const problem = await missing({ claude });
    if (problem) throw new Error(problem);
    // Not process.execPath: Homebrew's points at one version and disappears on upgrade.
    const node = findOnPath('node') ?? process.execPath;
    await start({ node, claude, script, dataDir: config.dataDir });
    console.log(`Running. Open http://localhost:${config.port}`);
  },
  async stop() {
    console.log(await stop(config) ? `Stopped. Your data is kept in ${config.dataDir}` : 'Not running');
  },
  async show() {
    console.log(draw(await loadData(), { width: process.stdout.columns ?? 80 }));
  },
  async watch() {
    const { stdin: input, stdout: output } = process;
    if (!input.isTTY || !output.isTTY) return commands.show();
    await watch({ load: loadData, draw, input, output });
  },
  async uninstall() {
    console.log(`This stops recording and deletes your whole history, in\n${config.dataDir}\nIt can't be undone.\n`);
    if (await answer('Type yes to go on: ') !== 'yes') {
      console.log('\nNothing was deleted');
      return;
    }
    await stop(config);
    await deleteData(config);
    console.log('\nStopped, and everything it saved is gone. To remove the program too:\n\n  brew uninstall claude-usage\n');
  },
  async read() {
    mkdirSync(config.dataDir, { recursive: true });
    console.log(JSON.stringify(await takeReading({ claudePath: findClaude(), cwd: config.dataDir })));
  },
  async import() {
    console.log(JSON.stringify(await importLogs(config)));
  },
  async 'idle-check'() {
    const { messages } = await loadStore(config.dataDir);
    console.log(idleVerdict(await loadReadings(config.dataDir), messages));
  },
  // What macOS runs in the background.
  async serve() {
    await serve({ ...config, claudePath: findClaude(), script });
  },
  async '--version'() {
    const { name, version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    console.log(name, version);
  },
};

const name = process.argv[2];
if (!Object.hasOwn(commands, name ?? '')) {
  console.error(HELP);
  process.exitCode = 1;
} else {
  await commands[name]().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
