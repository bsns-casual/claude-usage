import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { colorFor, watch } from '../src/watch.js';

test('color follows what the terminal can do, and NO_COLOR', () => {
  const tty = { isTTY: true };
  assert.equal(colorFor({ COLORTERM: 'truecolor' }, tty), 'full');
  assert.equal(colorFor({ TERM: 'xterm-256color' }, tty), '256');
  assert.equal(colorFor({ TERM: 'dumb' }, tty), false);
  assert.equal(colorFor({ COLORTERM: 'truecolor', NO_COLOR: '1' }, tty), false);
  assert.equal(colorFor({ COLORTERM: 'truecolor' }, { isTTY: false }), false);
});

// Stand-ins for a keyboard and a screen.
function terminal() {
  const input = Object.assign(new EventEmitter(), { raw: [], setRawMode(on) { this.raw.push(on); }, resume() {}, pause() {} });
  const output = Object.assign(new EventEmitter(), { columns: 80, rows: 24, text: '', write(text) { this.text += text; } });
  return { input, output };
}
const open = '\x1b[?1049h';
const closed = '\x1b[?25h\x1b[?1049l';

function begin(load) {
  const { input, output } = terminal();
  const sizes = [];
  const draw = (data, size) => { sizes.push(size); return `drawing ${data}`; };
  return { input, output, sizes, done: watch({ load, draw, input, output, every: 30 }) };
}

test('draws, keeps itself up to date, and puts the terminal back on q', async () => {
  let n = 0;
  const { input, output, done } = begin(async () => ++n);
  await sleep(100);
  input.emit('data', Buffer.from('q'));
  await done;
  assert.ok(output.text.startsWith(open));
  assert.match(output.text, /drawing 1[^]*drawing 2/);
  assert.ok(output.text.endsWith(closed));
  assert.deepEqual(input.raw, [true, false]);
  const drawn = n;
  await sleep(80);
  assert.equal(n, drawn, 'nothing runs on after it closes');
});

test('Ctrl-C and Escape close it too, but arrow keys do not', async () => {
  for (const key of ['\x03', '\x1b']) {
    const { input, output, done } = begin(async () => 1);
    await sleep(10);
    input.emit('data', Buffer.from('\x1b[A'));
    await sleep(10);
    assert.ok(!output.text.endsWith(closed));
    input.emit('data', Buffer.from(key));
    await done;
    assert.ok(output.text.endsWith(closed));
  }
});

test('redraws to fit when the window changes size', async () => {
  const { input, output, sizes, done } = begin(async () => 1);
  await sleep(10);
  Object.assign(output, { columns: 50, rows: 12 });
  output.emit('resize');
  input.emit('data', Buffer.from('q'));
  await done;
  assert.deepEqual([sizes[0], sizes.at(-1)], [{ width: 80, height: 23 }, { width: 50, height: 11 }]);
});

test('keeps the last picture and says so when the program stops', async () => {
  let n = 0;
  const { input, output, done } = begin(async () => { if (++n > 1) throw new Error('Not running'); return 'kept'; });
  await sleep(80);
  input.emit('data', Buffer.from('q'));
  await done;
  assert.match(output.text.slice(output.text.lastIndexOf('drawing')), /drawing kept[^]*Not running/);
});

test('fails plainly if it never could start, leaving the terminal alone', async () => {
  const { output, done } = begin(async () => { throw new Error('Not running'); });
  await assert.rejects(done, /Not running/);
  assert.equal(output.text, '');
});
