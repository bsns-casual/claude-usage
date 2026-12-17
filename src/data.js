import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { buildCycles, buildWeeks } from './cycles.js';
import { groupsFor } from './groups.js';
import { priceModel } from './prices.js';
import { loadReadings, status } from './readings.js';
import { buildExport, loadFriend } from './share.js';
import { loadStore } from './store.js';

function projectTotals(messages) {
  const totals = new Map();
  for (const { project, in: input, cw5, cw1, cr, out } of messages) {
    const name = project ?? 'unknown';
    totals.set(name, (totals.get(name) ?? 0) + input + cw5 + cw1 + cr + out);
  }
  return [...totals].map(([name, tokens]) => ({ name, tokens })).sort((a, b) => b.tokens - a.tokens);
}

function unknownModels(messages) {
  return [...new Set(messages.map(message => message.model))].sort()
    .map(model => ({ model, price: priceModel(model) }))
    .filter(({ price }) => !price.known)
    .map(({ model, price }) => ({ model, pricedAs: price.key }));
}

async function build({ dataDir, account, now }) {
  const readings = await loadReadings(dataDir);
  const { messages, hits } = await loadStore(dataDir);
  const plan = account?.plan ?? null;
  return { readings, messages, hits, plan, ...buildCycles({ readings, messages, hits, plan, now }) };
}

export async function buildStatus({ dataDir, account, trouble, now = new Date() }) {
  const { messages } = await loadStore(dataDir);
  return status(await loadReadings(dataDir), account, now, { messages, trouble });
}

const TEN_MINUTES = 10 * 60 * 1000;
const SOURCES = ['readings.jsonl', 'messages.jsonl', 'hits.jsonl', 'groups.json', 'friend.json'];

async function versionOf(file) {
  try {
    const { size, mtimeMs } = await stat(file);
    return `${size} ${mtimeMs}`;
  } catch { return null; }
}

// Everything the page draws. An open page asks every minute, and after a year of use the work takes a
// moment, so the last answer is given again until something it depends on changes. Time counts too,
// in steps of 10 minutes, since cycles start and end on those.
let last = { key: null, answer: null };
export async function buildData(options) {
  const { dataDir, account, importing, trouble, now = new Date() } = options;
  const versions = await Promise.all(SOURCES.map(name => versionOf(join(dataDir, name))));
  const key = JSON.stringify([dataDir, versions, account, importing, trouble, Math.floor(now.getTime() / TEN_MINUTES)]);
  if (key !== last.key) last = { key, answer: await buildFresh({ ...options, now }) };
  return last.answer;
}

async function buildFresh({ dataDir, account, importing, trouble, now }) {
  const { readings, messages, hits, plan, cycles, budget, recordedFrom } = await build({ dataDir, account, now });
  return {
    plan,
    status: status(readings, account, now, { messages, trouble }),
    recordedFrom,
    budget,
    cycles,
    weeks: buildWeeks({ readings, messages, hits }),
    groups: await groupsFor(dataDir, { cycles, now, settled: !importing }),
    projects: projectTotals(messages),
    unknownModels: unknownModels(messages),
    importing,
    friend: await loadFriend(dataDir),
  };
}

// The file to share, or null while the plan isn't known.
export async function buildShare({ dataDir, account, now = new Date() }) {
  const { plan, cycles, recordedFrom } = await build({ dataDir, account, now });
  return plan && buildExport({ cycles, plan, recordedFrom });
}
