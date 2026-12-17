import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COLORS } from '../web/colors.js';
import { cloud, oklab, shade, STEPS, strengthAt } from '../web/haze.js';

const near = (a, b, by, text) => assert.ok(Math.abs(a - b) <= by, `${text ?? ''} ${a} is not ${b}`);
const homes = ids => new Map(ids.map((id, i) => [id, { x: i / ids.length, y: 0.5 }]));
const band = (id, color, share) => ({ id, color, share });

test('a cycle never looks fuller for being softer: the haze is at half strength at its level', () => {
  for (const softness of [0, 0.5, 1]) for (const level of [0.2, 0.43, 0.9]) near(strengthAt(level, level, softness), 0.5, 0.001, `${softness} ${level}`);
});

test('the haze fades upward, and a full cycle has none missing', () => {
  for (const softness of [0, 1]) {
    const heights = [0, 0.2, 0.4, 0.6, 0.8, 1].map(y => strengthAt(y, 0.5, softness));
    assert.deepEqual(heights, heights.toSorted((a, b) => b - a));
    assert.equal(strengthAt(1, 1, softness), 1);
  }
});

test('even the lightest cycle leaves a glow on the floor', () => assert.ok(strengthAt(0, 0.01, 1) > 0.4));

test('makes a background the browser can read, for anything a cycle can hold', () => {
  const many = Object.entries(COLORS).map(([name, color]) => band(name, color, 1 / 12));
  for (const bands of [[band('a', COLORS.Blue, 1)], [band('a', COLORS.Blue, 0.98), band('b', COLORS.Pink, 0.02)], many]) {
    for (const level of [0.001, 0.5, 1]) for (const softness of [0, 1]) {
      const text = cloud(bands, level, softness, homes(bands.map(({ id }) => id)));
      assert.match(text, /^radial-gradient\(.*\)$/);
      assert.doesNotMatch(text, /NaN|undefined|Infinity|e-/);
    }
  }
});

test('the five steps of every color can be told apart, and stay its color', () => {
  for (const [name, color] of Object.entries(COLORS)) {
    const steps = Array.from({ length: STEPS }, (_, step) => shade(color, step).lab);
    assert.deepEqual(steps[0], oklab(color));
    const lights = steps.map(([l]) => l).sort((a, b) => a - b);
    for (let i = 1; i < STEPS; i++) assert.ok(lights[i] - lights[i - 1] >= 0.065, `${name}: ${lights}`);
    assert.ok(lights[0] > 0.38 && lights.at(-1) <= 0.95, `${name}: ${lights}`);
    for (const [, a, b] of steps) near(Math.atan2(b, a), Math.atan2(steps[0][2], steps[0][1]), 0.001, name);
  }
});

test('text is dark on pale blocks and white on the rest', () => {
  assert.equal(shade(COLORS.Mint, 0).light, true);
  assert.equal(shade(COLORS.Violet, 0).light, false);
  assert.equal(shade(COLORS.Purple, 2).light, true);
});

test('steps start over after five', () => assert.deepEqual(shade(COLORS.Blue, 7), shade(COLORS.Blue, 2)));
