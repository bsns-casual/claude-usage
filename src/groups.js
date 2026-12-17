import { access, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { COLORS, GROUP_COLORS, NEXT_COLORS, RETIRED_COLORS } from '../web/colors.js';
import { hasExactly, isObject } from './check.js';
import { OUTSIDE } from './cycles.js';
import { saveJson } from './files.js';

const GENERAL = 'general'; // holds every project not listed, so it can't be deleted
const MAX_NAME = 24;

const DAY = 24 * 60 * 60 * 1000;

const STARTING = { groups: [{ id: GENERAL, name: 'General', color: COLORS.Gray }], projects: {} };
const ALLOWED = new Set([...GROUP_COLORS, ...RETIRED_COLORS]);

const groupsFile = dir => join(dir, 'groups.json');
const tidy = name => name.trim();

function problem(value) {
  if (!hasExactly(value, ['groups', 'projects']) || !Array.isArray(value.groups) || !isObject(value.projects)) return 'Not valid';
  const ids = new Set();
  const names = new Set();
  for (const group of value.groups) {
    if (!hasExactly(group, ['id', 'name', 'color'])) return 'Not valid';
    const { id, name, color } = group;
    if (typeof id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(id) || ids.has(id)) return 'Not valid';
    if (typeof name !== 'string' || !tidy(name) || tidy(name).length > MAX_NAME) return `Names need 1 to ${MAX_NAME} characters`;
    if (names.has(tidy(name).toLowerCase())) return 'Two groups have the same name';
    if (!ALLOWED.has(color)) return 'Not valid';
    ids.add(id);
    names.add(tidy(name).toLowerCase());
  }
  if (!ids.has(GENERAL)) return 'General can be renamed, not deleted';
  if (!Object.values(value.projects).every(id => typeof id === 'string')) return 'Not valid';
  return null;
}

export function validateGroups(value) {
  const error = problem(value);
  return error ? { ok: false, error } : { ok: true };
}

export async function loadGroups(dir) {
  try {
    const value = JSON.parse(await readFile(groupsFile(dir), 'utf8'));
    if (validateGroups(value).ok) return value;
  } catch { /* none saved yet, or damaged */ }
  return structuredClone(STARTING);
}

export async function saveGroups(dir, value) {
  const answer = validateGroups(value);
  if (!answer.ok) return answer;
  const groups = value.groups.map(group => ({ ...group, name: tidy(group.name) }));
  const kept = new Set(groups.map(group => group.id));
  const projects = Object.fromEntries(
    Object.entries(value.projects).filter(([, id]) => id !== GENERAL && kept.has(id)));
  await mkdir(dir, { recursive: true });
  await saveJson(groupsFile(dir), { groups, projects });
  return answer;
}

// ---- Groups for someone new ----

// `garden-plan` becomes "Garden plan". Always a name that's allowed and not in `taken`.
function nameFor(project, taken) {
  const words = project.replace(/[-_\s]+/g, ' ').trim() || 'project';
  const whole = words[0].toUpperCase() + words.slice(1);
  for (let i = 1; ; i++) {
    const end = i === 1 ? '' : ` ${i}`;
    const name = whole.slice(0, MAX_NAME - end.length).trim() + end;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

// With everything in General, a new person's page would be all gray. So their biggest projects start
// with a group each: those with at least 10% of the last 30 days, three to five of them.
export function startingGroups(cycles, now) {
  const recent = cycles.filter(({ start }) => now - Date.parse(start) <= 30 * DAY);
  const totals = new Map();
  for (const { percent, shares } of recent.length ? recent : cycles) {
    for (const [project, share] of Object.entries(shares)) {
      if (project !== OUTSIDE) totals.set(project, (totals.get(project) ?? 0) + share * Math.min(100, percent));
    }
  }
  const all = [...totals.values()].reduce((sum, total) => sum + total, 0);
  const biggest = [...totals].filter(([, total]) => total > 0).sort((a, b) => b[1] - a[1])
    .filter(([, total], i) => i < 3 || (i < 5 && total >= all / 10));
  const taken = new Set(['general']);
  const groups = biggest.map(([project], i) => {
    const name = nameFor(project, taken);
    taken.add(name.toLowerCase());
    return { id: `start-${i + 1}`, name, color: NEXT_COLORS[i] };
  });
  return {
    groups: [...groups, ...structuredClone(STARTING.groups)],
    projects: Object.fromEntries(biggest.map(([project], i) => [project, groups[i].id])),
  };
}

// The saved groups, or starting ones if none were ever saved. Those are saved too, so that colors stay
// put, but only once there are two weeks to judge by. `settled` is false while logs are being read.
export async function groupsFor(dir, { cycles, now, settled }) {
  const missing = await access(groupsFile(dir)).then(() => false, error => error.code === 'ENOENT');
  if (!missing) return loadGroups(dir);
  const starting = startingGroups(cycles, now);
  const longEnough = cycles.some(({ start }) => now - Date.parse(start) >= 14 * DAY);
  if (settled && longEnough && starting.groups.length > 1) await saveGroups(dir, starting);
  return starting;
}
