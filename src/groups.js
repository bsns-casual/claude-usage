import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { GROUP_COLORS } from '../web/colors.js';
import { hasExactly, isObject } from './check.js';
import { saveJson } from './files.js';

const GENERAL = 'general'; // holds every project not listed, so it can't be deleted
const MAX_NAME = 24;

const STARTING = { groups: [{ id: GENERAL, name: 'General', color: '#338ced' }], projects: {} };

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
    if (!GROUP_COLORS.includes(color)) return 'Not valid';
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
