import { mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { dayOf } from '../web/days.js';
import { hasExactly, isObject } from './check.js';
import { saveJson } from './files.js';

const VERSION = 1;
const PLANS = ['Pro', 'Max', 'Ultra'];
const MAX_A_DAY = 5;
const MAX_DAYS = 3700;
const MAX_LABEL = 24;
const REFUSED = { ok: false, error: 'Not a usage file' };

const friendFile = dir => join(dir, 'friend.json');

// The file that gets shared. Built up from nothing, so a new field elsewhere can't slip in.
export function buildExport({ cycles, plan, recordedFrom }) {
  const days = {};
  for (const { start, percent } of cycles) {
    if (!(percent > 0)) continue;
    (days[dayOf(start)] ??= []).push(Math.min(100, Math.max(1, Math.round(percent))));
  }
  for (const list of Object.values(days)) {
    while (list.length > MAX_A_DAY) list.splice(list.indexOf(Math.min(...list)), 1);
  }
  return { version: VERSION, plan, recorded_from: recordedFrom, days };
}

function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}

const isDay = list => Array.isArray(list) && list.length >= 1 && list.length <= MAX_A_DAY
  && list.every(value => Number.isInteger(value) && value >= 0 && value <= 100);

// Accepts exactly the shape above and nothing else.
export function validateImport(value) {
  if (!hasExactly(value, ['version', 'plan', 'recorded_from', 'days'])) return REFUSED;
  const { version, plan, recorded_from: recordedFrom, days } = value;
  if (version !== VERSION || !PLANS.includes(plan) || !isObject(days)) return REFUSED;
  if (recordedFrom !== null && !isDate(recordedFrom)) return REFUSED;
  const entries = Object.entries(days);
  if (entries.length > MAX_DAYS || !entries.every(([day, list]) => isDate(day) && isDay(list))) return REFUSED;
  return { ok: true, data: { version, plan, recorded_from: recordedFrom, days: Object.fromEntries(entries) } };
}

function readFriend(value) {
  if (!hasExactly(value, ['label', 'data'])) return REFUSED;
  const answer = validateImport(value.data);
  if (!answer.ok) return answer;
  const label = typeof value.label === 'string' ? value.label.trim() : '';
  if (!label || label.length > MAX_LABEL) return { ok: false, error: `Names need 1 to ${MAX_LABEL} characters` };
  return { ok: true, friend: { label, data: answer.data } };
}

// One friend at a time. A new one replaces the last.
export async function saveFriend(dir, value) {
  const { ok, error, friend } = readFriend(value);
  if (!ok) return { ok, error };
  await mkdir(dir, { recursive: true });
  await saveJson(friendFile(dir), friend);
  return { ok };
}

export async function loadFriend(dir) {
  try { return readFriend(JSON.parse(await readFile(friendFile(dir), 'utf8'))).friend ?? null; } catch { return null; }
}

export async function removeFriend(dir) {
  await rm(friendFile(dir), { force: true });
}
