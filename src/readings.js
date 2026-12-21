import { mkdir, open, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
export const CYCLE_MS = 5 * HOUR;
export const WEEK_MS = 7 * DAY;
const LEAST_DROP = 5; // points. Anything smaller could be rounding
const FAILURES_BEFORE_WARNING = 3; // at one reading every 10 minutes, 30 minutes

const MESSAGES = {
  'signed-out': 'Signed out. Run claude auth login',
  'timeout': 'No reading from Claude Code',
  'failed': 'No reading from Claude Code',
  'not-found': 'Claude Code not found',
  'format': 'Claude Code changed its report',
};

const ms = time => new Date(time).getTime();
const iso = time => new Date(time).toISOString();
const readingsFile = dir => join(dir, 'readings.jsonl');

export async function appendReading(dir, reading) {
  await mkdir(dir, { recursive: true });
  const file = await open(readingsFile(dir), 'a+');
  try {
    const { size } = await file.stat();
    let gap = '';
    if (size > 0) {
      const { buffer } = await file.read(Buffer.alloc(1), 0, 1, size - 1);
      if (buffer.toString() !== '\n') gap = '\n'; // the last save was cut off
    }
    await file.write(gap + JSON.stringify(reading) + '\n');
  } finally {
    await file.close();
  }
}

export async function loadReadings(dir) {
  let text;
  try {
    text = await readFile(readingsFile(dir), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  const readings = [];
  for (const line of text.split('\n')) {
    try {
      const reading = JSON.parse(line);
      if (typeof reading?.at === 'string') readings.push(reading);
    } catch { /* a blank or cut-off line */ }
  }
  return readings.sort((a, b) => ms(a.at) - ms(b.at));
}

export function roundReset(time) {
  return iso(Math.round(ms(time) / (10 * MINUTE)) * 10 * MINUTE);
}

// Anthropic sometimes clears a limit early and leaves its reset time as it was, so the percentage drops
// partway through a period. Splits a period's readings, each { at, percent }, where that happened. The
// next reading has to agree, so that one wrong reading doesn't count.
export function splitAtResets(rows) {
  const parts = [[]];
  let top = 0;
  rows.forEach((row, i) => {
    const dropped = top - row.percent >= LEAST_DROP && row.percent < top / 2;
    if (dropped && rows[i + 1]?.percent < top) {
      parts.push([]);
      top = 0;
    }
    parts.at(-1).push(row);
    top = Math.max(top, row.percent);
  });
  return parts;
}

const highest = rows => Math.max(0, ...rows.map(row => row.percent));

// What was used in each period, keyed by when it resets: the highest reading, plus the highest after each
// early reset. `since` is only the last of those, which is what Claude itself shows.
function used(readings, limit, length) {
  const byEnd = new Map();
  for (const reading of readings) {
    const row = reading.ok && reading[limit];
    if (!row) continue;
    const end = roundReset(row.resetsAt);
    if (!byEnd.has(end)) byEnd.set(end, []);
    byEnd.get(end).push({ at: reading.at, percent: row.percent });
  }
  return [...byEnd]
    .map(([end, rows]) => {
      const parts = splitAtResets(rows);
      return {
        start: iso(ms(end) - length), end,
        percent: parts.reduce((total, part) => total + highest(part), 0),
        since: highest(parts.at(-1)),
        resetAt: parts.length > 1 ? parts.at(-1)[0].at : null,
      };
    })
    .sort((a, b) => ms(a.start) - ms(b.start));
}

export function recordedCycles(readings) {
  return used(readings, 'session', CYCLE_MS).filter(cycle => cycle.percent > 0);
}

export function recordedWeeks(readings) {
  return used(readings, 'weekly', WEEK_MS);
}

function signInWarning(account, now) {
  if (!account?.signInEnds) return null;
  const left = ms(account.signInEnds) - ms(now);
  if (left < 0 || left > 3 * DAY) return null;
  const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(ms(account.signInEnds));
  return `Sign in again by ${date}`;
}

// Having no 5-hour row is normal while nothing is used. But if the logs show work, and three readings
// since then still have no row, the row has probably been renamed and cycles are going unrecorded.
function cyclesWentMissing(readings, messages, account) {
  if (account?.plan === 'Ultra') return false; // has no 5-hour limit
  const since = readings.slice(readings.findLastIndex(reading => reading.session) + 1).filter(reading => reading.ok);
  if (since.length <= FAILURES_BEFORE_WARNING) return false;
  const from = ms(since[0].at);
  const to = ms(since.at(-FAILURES_BEFORE_WARNING).at);
  return messages.some(message => ms(message.t) >= from && ms(message.t) < to);
}

// `trouble` is what went wrong inside the program: { saving, logs }, each true or missing.
export function status(readings, account, now, { messages = [], trouble = {} } = {}) {
  const lastOk = readings.findLastIndex(reading => reading.ok);
  const lastOkAt = readings[lastOk]?.at ?? null;
  const failing = message => ({ state: 'failing', lastOkAt, message });
  if (trouble.saving) return failing("Can't save readings. Check disk space");
  if (readings.length) {
    const failures = readings.length - 1 - lastOk;
    if (failures >= FAILURES_BEFORE_WARNING || !lastOkAt) return failing(MESSAGES[readings.at(-1).reason] ?? MESSAGES.failed);
    if (cyclesWentMissing(readings, messages, account)) return failing(MESSAGES.format);
  }
  if (trouble.logs) return failing("Can't copy some logs. See usage.log");
  if (!readings.length) return { state: 'waiting', lastOkAt: null, message: null };
  return { state: 'ok', lastOkAt, message: signInWarning(account, now) };
}

// Does taking a reading start a cycle by itself? Looks for three good readings in a row with nothing used.
export function idleVerdict(readings, messages) {
  const good = readings.filter(reading => reading.ok);
  const usedBetween = (from, to) => messages.some(m => ms(m.t) >= from && ms(m.t) <= to);
  let verdict = 'not-yet';
  for (let i = 2; i < good.length; i++) {
    const three = good.slice(i - 2, i + 1);
    const last = ms(three[2].at);
    if (three.every(reading => !reading.session)) {
      if (!usedBetween(ms(three[0].at), last)) verdict = 'ok';
      continue;
    }
    if (!three.every(reading => reading.session?.percent === 0)) continue;
    const resets = three.map(reading => ms(reading.session.resetsAt));
    const started = Math.min(...resets) - CYCLE_MS;
    if (Math.max(...resets) - Math.min(...resets) < MINUTE) {
      if (!usedBetween(started - 10 * MINUTE, last)) return 'starts-cycles';
    } else if (!usedBetween(ms(three[0].at), last)) {
      verdict = 'ok';
    }
  }
  return verdict;
}
