import { execFile } from 'node:child_process';
import { homedir, userInfo } from 'node:os';
import { dirname } from 'node:path';

const USAGE_ARGS = [
  '-p', '/usage', '--output-format', 'stream-json', '--verbose',
  '--no-session-persistence', '--setting-sources', '',
];
const PLANS = { pro: 'Pro', max: 'Max', ultra: 'Ultra' };

// Runs Claude Code directly (no shell), with almost none of our environment.
function run(claudePath, args, { cwd, timeoutMs }) {
  const env = { HOME: homedir(), USER: userInfo().username, PATH: `/usr/bin:/bin:${dirname(claudePath)}` };
  return new Promise(resolve => {
    const child = execFile(claudePath, args,
      { cwd, env, timeout: timeoutMs, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024 },
      (error, stdout) => resolve({ error, stdout: stdout || '' }));
    child.stdin?.on('error', () => {});
    child.stdin?.end(); // otherwise it waits a few seconds for piped input
  });
}

function parseJson(text) {
  try { return JSON.parse(text); } catch { return null; }
}

function isoTime(value) {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

// One limit row: null when there is no such limit running, undefined when it can't be understood.
function readLimit(row) {
  if (!row || row.resets_at == null) return null;
  const resetsAt = isoTime(row.resets_at);
  if (!resetsAt || !Number.isFinite(row.percent)) return undefined;
  return { percent: row.percent, resetsAt };
}

export function parseUsage(stdout, at) {
  const failure = { at, ok: false, reason: 'format' };
  let report;
  for (const text of stdout.split('\n')) report = parseJson(text)?.usage_report ?? report;
  // Offline or signed out: the report arrives with its limits left empty.
  const limits = report?.rate_limits === null ? null : report?.rate_limits?.limits;
  if (limits === null) return { at, ok: false, reason: 'failed' };
  if (!Array.isArray(limits)) return failure;
  const sessionRow = limits.find(row => row?.kind === 'session');
  const weeklyRow = limits.find(row => row?.kind === 'weekly_all');
  // Neither limit present means the rows were renamed, not that nothing was used.
  if (!sessionRow && !weeklyRow) return failure;
  const session = readLimit(sessionRow);
  const weekly = readLimit(weeklyRow);
  if (session === undefined || weekly === undefined) return failure;
  return { at, ok: true, session, weekly };
}

// The answer also holds an email and an organisation. Only these three fields leave this function.
async function readAccount(claudePath) {
  const { stdout } = await run(claudePath, ['auth', 'status'], { timeoutMs: 30000 });
  const answer = parseJson(stdout);
  if (!answer) return null;
  return {
    signedIn: answer.loggedIn === true,
    plan: PLANS[answer.subscriptionType] ?? null,
    signInEnds: isoTime(answer.loginExpiresAt),
  };
}

export async function getAccount({ claudePath }) {
  return await readAccount(claudePath) ?? { signedIn: false, plan: null, signInEnds: null };
}

export async function takeReading({ claudePath, cwd, at = new Date().toISOString(), timeoutMs = 60000 }) {
  const { error, stdout } = await run(claudePath, USAGE_ARGS, { cwd, timeoutMs });
  if (error?.code === 'ENOENT') return { at, ok: false, reason: 'not-found' };
  if (error?.killed) return { at, ok: false, reason: 'timeout' };
  const reading = parseUsage(stdout, at);
  if (reading.ok) return reading;
  const account = await readAccount(claudePath);
  if (account && !account.signedIn) return { at, ok: false, reason: 'signed-out' };
  return error ? { at, ok: false, reason: 'failed' } : reading;
}
