import { basename } from 'node:path';
import { pathsIn } from './projects.js';

const TEN_MINUTES = 10 * 60 * 1000;
const HOUR = 6 * TEN_MINUTES;
const REACH = { session: 5 * HOUR, weekly: 7 * 24 * HOUR };
const KINDS = { five_hour: 'session', seven_day: 'weekly' };
const LIMIT_TEXT = /hit your (session|5-hour|weekly) limit · resets (?:([A-Z][a-z]{2} \d{1,2}) at )?(\d{1,2})(?::(\d{2}))?(am|pm) \(([^)]+)\)/;

const iso = time => new Date(time).toISOString();

// "resets 9:10pm (America/New_York)" names a clock time, not a moment. Step forward from the hit
// until a clock in that place shows it.
function findReset(at, kind, { date, hour, minute, half, zone }) {
  let clock;
  try {
    clock = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
    });
  } catch { return null; }
  const start = Date.parse(at);
  const first = Math.ceil(start / TEN_MINUTES) * TEN_MINUTES;
  for (let time = first; time <= start + REACH[kind]; time += TEN_MINUTES) {
    const parts = Object.fromEntries(clock.formatToParts(time).map(part => [part.type, part.value]));
    if (Number(parts.hour) === hour && Number(parts.minute) === minute && parts.dayPeriod.toLowerCase() === half
      && (!date || date === `${parts.month} ${parts.day}`)) return iso(time);
  }
  return null;
}

function readHit(line) {
  const at = line.timestamp;
  if (Number.isFinite(line.quotaLimits?.resetsAt)) {
    const kind = KINDS[line.quotaLimits.rateLimitType];
    return kind ? { at, kind, resetsAt: iso(line.quotaLimits.resetsAt * 1000) } : null;
  }
  const text = blocks(line).map(block => block.text ?? '').join(' ');
  const match = LIMIT_TEXT.exec(text);
  if (!match) return null;
  const [, name, date, hour, minute, half, zone] = match;
  const kind = name === 'weekly' ? 'weekly' : 'session';
  const resetsAt = findReset(at, kind, { date, hour: Number(hour), minute: Number(minute ?? 0), half, zone });
  return resetsAt && { at, kind, resetsAt };
}

function blocks(line) {
  const content = line.message?.content;
  return Array.isArray(content) ? content.filter(block => block && typeof block === 'object') : [];
}

// The last project a message's tool calls touch, or null.
function projectOf(line, findProject) {
  let project = null;
  for (const { type, input } of blocks(line)) {
    if (type !== 'tool_use' || !input) continue;
    const paths = [input.file_path, input.path, input.notebook_path].filter(path => typeof path === 'string');
    if (typeof input.command === 'string') paths.push(...pathsIn(input.command));
    for (const path of paths) project = findProject(path) ?? project;
  }
  return project;
}

function homeProject(cwd, findProject) {
  if (typeof cwd !== 'string') return null;
  return findProject(cwd) ?? (basename(cwd) || null);
}

// Reads one Claude Code log. Keeps counts and names only, never what was said.
export async function parseLog(lines, findProject) {
  const messages = new Map();
  const hits = [];
  let project = null;
  for await (const text of lines) {
    if (!text.includes('"assistant"')) continue; // cheaper than parsing every line
    let line;
    try { line = JSON.parse(text); } catch { continue; }
    if (line?.type !== 'assistant' || Number.isNaN(Date.parse(line.timestamp))) continue;
    if (line.isApiErrorMessage) {
      const hit = readHit(line);
      if (hit) hits.push(hit);
      continue;
    }
    const { id, model, usage } = line.message ?? {};
    if (!id || !usage || model === '<synthetic>') continue;
    project = projectOf(line, findProject) ?? project;

    const key = `${id}:${line.requestId ?? ''}`;
    const seen = messages.get(key);
    const current = project ?? homeProject(line.cwd, findProject);
    if (seen && seen.out >= (usage.output_tokens ?? 0)) {
      seen.project = current;
      continue;
    }
    const writes = usage.cache_creation;
    messages.set(key, {
      id: key,
      t: seen?.t ?? iso(line.timestamp),
      model: String(model),
      in: usage.input_tokens ?? 0,
      cw5: writes ? writes.ephemeral_5m_input_tokens ?? 0 : usage.cache_creation_input_tokens ?? 0,
      cw1: writes?.ephemeral_1h_input_tokens ?? 0,
      cr: usage.cache_read_input_tokens ?? 0,
      out: usage.output_tokens ?? 0,
      project: current,
    });
  }
  return { messages: [...messages.values()], hits };
}
