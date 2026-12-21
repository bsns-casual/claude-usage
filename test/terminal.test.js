process.env.TZ = 'America/New_York';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../src/terminal.js';
import { GROUP_COLORS } from '../web/colors.js';

const now = new Date('2026-12-17T13:43:00-05:00');
const cycle = (start, percent, source = 'recorded', more = {}) => {
  const at = new Date(start);
  return { start: at.toISOString(), end: new Date(at.getTime() + 5 * 3600e3).toISOString(), percent, source, hitAt: null, shares: { garden: 1 }, ...more };
};
const groups = {
  groups: [{ id: 'games', name: 'Games', color: '#338ced' }, { id: 'kitchen', name: 'Kitchen', color: '#e76624' }, { id: 'general', name: 'General', color: '#b4b4ba' }],
  projects: { garden: 'games', kitchen: 'kitchen' },
};
const data = {
  plan: 'Pro', groups, recordedFrom: '2026-12-17',
  status: { state: 'ok', lastOkAt: '2026-12-17T18:39:00.000Z', message: null },
  weeks: [{ start: '2026-12-11T04:00:00.000Z', end: '2026-12-18T04:00:00.000Z', percent: 28, source: 'recorded' }],
  cycles: [
    cycle('2026-12-10T12:00:00-05:00', 90, 'estimated'),
    cycle('2026-12-15T11:40:00-05:00', 51, 'estimated'),
    cycle('2026-12-15T18:00:00-05:00', 100, 'limit', { hitAt: '2026-12-16T02:02:00.000Z' }),
    cycle('2026-12-17T08:20:00-05:00', 77),
    cycle('2026-12-17T13:20:00-05:00', 14),
  ],
};
const plain = (more = {}, options = {}) => render({ ...data, ...more }, { now, width: 80, color: false, ...options });
const line = (text, start) => text.split('\n').find(one => one.startsWith(start));

test('shows the current cycle, the week and when each resets', () => {
  const text = plain();
  assert.match(line(text, 'Claude Usage'), /^Claude Usage +Thu 17 Dec$/);
  assert.match(line(text, 'Cycle'), /^Cycle +▮▯▯▯▯▯▯▯▯▯ +14% +resets 6:20pm$/);
  assert.match(line(text, 'Week'), /^Week +▮▮▮▯▯▯▯▯▯▯ +28% +resets 11pm$/);
});

test('after a limit reset, the current cycle and week show what Claude shows, and the day shows everything used', () => {
  const cycles = [...data.cycles.slice(0, -1), { ...data.cycles.at(-1), percent: 75, since: 15, resetAt: '2026-12-17T18:30:00.000Z' }];
  const text = plain({ cycles, weeks: [{ ...data.weeks[0], percent: 38, since: 10, resetAt: '2026-12-17T18:30:00.000Z' }] });
  assert.match(line(text, 'Cycle'), / 15% /);
  assert.match(line(text, 'Week'), / 10% /);
  assert.match(line(text, 'Thu 17'), / 75%$/);
});

test('says when limits are 2x', () => {
  const at = now => render(data, { now: new Date(now), width: 80, color: false });
  assert.match(at('2026-12-22T12:00:00-05:00'), /\n2x limits until 3 Jan\n/);
  assert.doesNotMatch(at('2026-12-17T13:43:00-05:00'), /2x/);
});

test('a reset on another day names the day', () => {
  const weeks = [{ ...data.weeks[0], end: '2026-12-20T04:00:00.000Z' }];
  assert.match(line(plain({ weeks }), 'Week'), /resets Sat 11pm$/);
});

test('shows seven days, newest first, each cycle in order', () => {
  const text = plain();
  const days = text.split('\n').map(one => /^(\w{3} \d+)( |$)/.exec(one)?.[1]).filter(Boolean);
  assert.deepEqual(days, ['Thu 17', 'Wed 16', 'Tue 15', 'Mon 14', 'Sun 13', 'Sat 12', 'Fri 11']);
  assert.match(line(text, 'Thu 17'), /▮▮▮▮▮▮▮▮▯▯ +77% .*▮▯▯▯▯▯▯▯▯▯ +14%/);
});

test('marks estimates and limit hits without needing color', () => {
  const text = plain();
  assert.match(line(text, 'Tue 15'), / ~51% .* 100% ✕/);
  assert.doesNotMatch(line(text, 'Thu 17'), /~/);
  assert.match(text, /~ estimated/);
  assert.match(text, /✕ hit limit/);
  const only = plain({ cycles: data.cycles.slice(-2) });
  assert.doesNotMatch(only, /estimated|hit limit/);
});

test('no cycle running and no week yet', () => {
  const text = plain({ cycles: data.cycles.slice(0, 3), weeks: [] });
  assert.match(line(text, 'Cycle'), /^Cycle +none running$/);
  assert.equal(line(text, 'Week'), undefined);
});

test('says how fresh it is, or what is wrong', () => {
  assert.match(plain(), /\nLast reading 4m ago$/);
  assert.match(plain({ status: { state: 'failing', lastOkAt: null, message: 'Signed out. Run claude auth login' } }), /\nSigned out\. Run claude auth login$/);
  assert.match(plain({ status: { state: 'waiting', lastOkAt: null, message: null } }), /\nNo readings yet$/);
});

test('fits the window: shorter bars, then none', () => {
  const busy = { cycles: [8, 12, 16, 20].map((hour, i) => cycle(`2026-12-17T${String(hour).padStart(2, '0')}:00:00-05:00`, 20 * (i + 1))) };
  for (const width of [100, 80, 60, 40]) {
    const longest = Math.max(...plain(busy, { width }).split('\n').map(one => [...one].length));
    assert.ok(longest <= width, `${longest} in ${width}`);
  }
  assert.match(line(plain(busy, { width: 40 }), 'Thu 17'), /^Thu 17 +20% +40% +60% +80%$/);
});

test('fits the height by showing fewer days, and always shows today', () => {
  for (const height of [30, 16, 12, 5]) {
    const text = plain({}, { height });
    assert.ok(text.split('\n').length <= Math.max(height, 10), `${height}`);
    assert.ok(line(text, 'Thu 17'));
  }
});

test('color: project colors, and none when asked for none', () => {
  const full = plain({}, { color: 'full' });
  assert.ok(full.includes('\x1b[38;2;51;140;237m'));
  assert.ok(!plain().includes('\x1b'));
  // eslint-disable-next-line no-control-regex
  assert.equal(full.replace(/\x1b\[[0-9;]*m/g, ''), plain());
  assert.ok(full.endsWith('\x1b[0m') || !/\x1b\[[1-9][0-9;]*m[^\x1b]*$/.test(full), 'color never runs on past the end');
});

test('names cannot send commands to the terminal', () => {
  const bad = { ...groups, groups: [{ id: 'games', name: 'A\x1b]0;x\x07\x1b[2J\nB', color: '#338ced' }, groups.groups[2]] };
  const text = plain({ groups: bad });
  // eslint-disable-next-line no-control-regex
  assert.ok(!/[\x00-\x09\x0b-\x1f\x7f-\x9f]/.test(text));
  assert.match(text, /A.*B/);
});

test('every group color is exactly the page\'s, or the closest of 256 by eye, with no two alike', () => {
  const codes = { 256: new Set() };
  for (const color of GROUP_COLORS) {
    const one = { ...groups, groups: [{ id: 'games', name: 'Games', color }, ...groups.groups.slice(1)] };
    const rgb = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16)).join(';');
    assert.ok(plain({ groups: one }, { color: 'full' }).includes(`\x1b[38;2;${rgb}m●`), color);
    // eslint-disable-next-line no-control-regex
    codes[256].add(/\x1b\[38;5;(\d+)m●\x1b\[0m \x1b\[90mGames/.exec(plain({ groups: one }, { color: '256' }))[1]);
  }
  assert.equal(codes[256].size, GROUP_COLORS.length);
  for (const [color, code] of [['#338ced', 33], ['#8d33e8', 93], ['#f2b03c', 214], ['#b4b4ba', 249]]) assert.ok(codes[256].has(String(code)), color);
});
