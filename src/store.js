import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { saveJson, saveText } from './files.js';
import { parseLog } from './logs.js';
import { makeProjectFinder } from './projects.js';
import { roundReset } from './readings.js';

const byTime = key => (a, b) => Date.parse(a[key]) - Date.parse(b[key]);
const toLines = items => items.map(item => JSON.stringify(item) + '\n').join('');

async function read(file) {
  try { return await readFile(file, 'utf8'); } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw error;
  }
}

async function readLines(file) {
  const items = [];
  for (const line of (await read(file)).split('\n')) {
    try { items.push(JSON.parse(line)); } catch { /* blank or cut off */ }
  }
  return items;
}

// Splits on newlines only. Node's own line reader also splits on two rarer characters that
// Claude Code leaves inside its lines.
async function* linesOf(file) {
  let rest = '';
  for await (const chunk of createReadStream(file, { encoding: 'utf8', highWaterMark: 1024 * 1024 })) {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop();
    yield* lines;
  }
  if (rest) yield rest;
}

// One folder at a time, so a folder that can't be opened only costs itself.
async function findLogs(dir, report) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch (error) {
    report(error);
    return [];
  }
  const found = [];
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...await findLogs(path, report));
    else if (entry.isFile() && entry.name.endsWith('.jsonl')) found.push(path);
  }
  return found;
}

const files = dataDir => ({
  messages: join(dataDir, 'messages.jsonl'),
  hits: join(dataDir, 'hits.jsonl'),
  imported: join(dataDir, 'imported.json'),
});

export async function loadStore(dataDir) {
  const { messages, hits } = files(dataDir);
  return {
    messages: (await readLines(messages)).sort(byTime('t')),
    hits: (await readLines(hits)).sort(byTime('at')),
  };
}

export async function importLogs({ logsDir, dataDir, home = homedir() }) {
  await mkdir(dataDir, { recursive: true });
  const saved = files(dataDir);
  const store = await loadStore(dataDir);
  const messages = new Map(store.messages.map(message => [message.id, message]));
  const hits = new Map();
  const addHit = hit => {
    const key = `${hit.kind} ${roundReset(hit.resetsAt)}`;
    if (!hits.has(key) || Date.parse(hit.at) < Date.parse(hits.get(key).at)) hits.set(key, hit);
  };
  store.hits.forEach(addHit);
  let before = {};
  if (messages.size) { // with our copy missing or empty, read every log again
    try { before = JSON.parse(await read(saved.imported)); } catch { /* none yet */ }
  }

  const findProject = makeProjectFinder({ home });
  const imported = {};
  const result = { files: 0, added: 0, updated: 0, failed: 0 };
  const report = error => {
    if (error.code === 'ENOENT') return; // deleted meanwhile, or no logs yet
    console.error('Could not read a log:', error.code ?? error.name); // a message can hold a path
    result.failed++;
  };
  for (const file of await findLogs(logsDir, report)) {
    const key = createHash('sha256').update(file).digest('hex').slice(0, 16); // a path names projects, so only its hash is kept
    let found;
    let version;
    try {
      const { size, mtimeMs } = await stat(file); // before reading: anything written meanwhile is caught next time
      version = `${size} ${mtimeMs}`;
      if (before[key] === version) { imported[key] = version; continue; }
      found = await parseLog(linesOf(file), findProject);
    } catch (error) {
      report(error);
      continue;
    }
    imported[key] = version;
    result.files++;
    found.hits.forEach(addHit);
    for (const message of found.messages) {
      const old = messages.get(message.id);
      if (old && old.out >= message.out) continue;
      messages.set(message.id, message);
      result[old ? 'updated' : 'added']++;
    }
  }

  if (result.files) {
    await saveText(saved.messages, toLines([...messages.values()].sort(byTime('t'))));
    await saveText(saved.hits, toLines([...hits.values()].sort(byTime('at'))));
    await saveJson(saved.imported, imported); // last, so a crash before this only means reading again
  }
  return result;
}

// One import at a time. Asking during an import gives you that one.
export function makeImporter(options) {
  let running = null;
  let trouble = false;
  async function start() {
    try {
      const result = await importLogs(options);
      trouble = result.failed > 0;
      return result;
    } catch (error) {
      trouble = true;
      throw error;
    } finally {
      running = null;
    }
  }
  return {
    get busy() { return running !== null; },
    get trouble() { return trouble; }, // did the last one miss anything?
    run() {
      running ??= start();
      return running;
    },
  };
}
