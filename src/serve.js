import { mkdir, readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { getAccount, takeReading } from './claude.js';
import { NAME } from './config.js';
import { appendReading } from './readings.js';
import { saveJson } from './files.js';
import { createServer } from './server.js';
import { makeImporter } from './store.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

// Runs `job` now and then every `every` ms, one at a time. Compares clock times in short steps
// because a single long timer can be late after the Mac has slept.
function repeat(every, job) {
  let last = -Infinity;
  let busy = false;
  const tick = async () => {
    const now = Date.now();
    if (busy || (now >= last && now - last < every)) return;
    busy = true;
    last = now;
    try { await job(); } catch (error) { console.error(error.code ?? error.message); } finally { busy = false; }
  };
  tick();
  setInterval(tick, Math.min(every, 30 * 1000));
}

// Homebrew updates by pointing the same path at a new folder and deleting the old one. When that
// happens, stop, and macOS starts the new version. While the path points nowhere, carry on.
function watchForUpdate(script, running, every) {
  repeat(every, async () => {
    const current = await realpath(script).catch(() => running);
    if (current === running) return;
    console.log('New version. Restarting');
    process.exit(1);
  });
}

async function loadPlan(file) {
  try { return JSON.parse(await readFile(file, 'utf8')).plan ?? null; } catch { return null; }
}

export async function serve({ dataDir, logsDir, port, readEveryMs, importEveryMs, claudePath, script }) {
  process.title = NAME;
  const running = await realpath(script); // before anything else, while it's sure to be there
  await mkdir(dataDir, { recursive: true });
  const accountFile = join(dataDir, 'account.json');
  let account = { plan: await loadPlan(accountFile), signInEnds: null };
  let lastReason = null;
  let saving = false; // true after a reading that couldn't be saved

  async function read() {
    const reading = await takeReading({ claudePath, cwd: dataDir });
    try {
      await appendReading(dataDir, reading);
      saving = false;
    } catch (error) {
      saving = true;
      throw error;
    }
    const reason = reading.ok ? null : reading.reason;
    if (reason !== lastReason) console.log(reading.at, reason ? `no reading: ${reason}` : 'reading');
    lastReason = reason;
  }

  // The plan is kept on disk so signing out doesn't lose it. Nothing else about the account is.
  async function checkAccount() {
    const found = await getAccount({ claudePath });
    const plan = found.plan ?? account.plan;
    if (plan !== account.plan) await saveJson(accountFile, { plan });
    account = { plan, signInEnds: found.signInEnds };
  }

  const importer = makeImporter({ logsDir, dataDir });
  const server = createServer({
    dataDir, importer, getAccount: () => account, getTrouble: () => ({ saving, logs: importer.trouble }),
  });
  server.on('error', error => {
    console.error(error.code === 'EADDRINUSE' ? `Already running on port ${port}` : error.message);
    process.exit(1);
  });
  // Nothing is read until the port is ours, so two copies never both record.
  server.listen(port, '127.0.0.1', () => {
    console.log(`Usage is at http://localhost:${port}`);
    repeat(readEveryMs, read);
    repeat(HOUR, checkAccount);
    repeat(importEveryMs, () => importer.run());
    watchForUpdate(script, running, Math.min(readEveryMs, MINUTE));
  });
}
