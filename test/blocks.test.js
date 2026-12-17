import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupTexts, homesOf, layOut, partsOf, ranksOf, stepsOf, wholeParts } from '../web/blocks.js';

const groupOf = project => (project === '@outside' ? '@outside' : { chess: 'games', cards: 'games', novel: 'novel' }[project] ?? 'general');
const cycle = (percent, shares) => ({ percent, shares });
const view = { groupOf, ranks: new Map() };
const parts = (percent, shares) => partsOf(cycle(percent, shares), view);
const sum = list => list.reduce((a, b) => a + b, 0);
const number = text => (text === '<1%' ? 0 : parseInt(text, 10));
const near = (a, b, text) => assert.ok(Math.abs(a - b) < 1e-9, `${text ?? ''} ${a} is not ${b}`);

test('whole numbers add up to the rounded total', () => {
  assert.deepEqual(wholeParts([33.4, 33.3, 33.3], 100), [34, 33, 33]);
  assert.deepEqual(wholeParts([0.4, 0.4, 0.4], 1.2), [1, 0, 0]);
  assert.deepEqual(wholeParts([], 0), []);
});

// Cycles with awkward shares, the same ones every time.
function awkward(count) {
  let seed = 11;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const names = ['chess', 'cards', 'novel', '@outside', 'a', 'b', 'c', 'd', 'e', 'f', 'g'];
  return Array.from({ length: count }, () => {
    const picked = names.filter(() => random() < 0.5);
    const weights = (picked.length ? picked : ['a']).map(name => [name, random() ** 4 + 1e-4]);
    const all = sum(weights.map(([, weight]) => weight));
    return cycle(random() * 130 + 0.1, Object.fromEntries(weights.map(([name, weight]) => [name, weight / all])));
  });
}

test('projects add up to their group, and groups to the total', () => {
  for (const one of awkward(300)) {
    const total = Math.min(100, Math.round(one.percent));
    const texts = groupTexts(one, groupOf);
    assert.equal(sum([...texts.values()].map(number)), total, JSON.stringify(one));
    const list = partsOf(one, view);
    for (const [group, text] of texts) {
      assert.equal(sum(list.filter(part => part.group === group).map(part => number(part.text))), number(text), `${group} ${JSON.stringify(one)}`);
    }
  }
});

test('over 100% the parts add up to 100, and almost nothing reads <1%', () => {
  assert.deepEqual([...groupTexts(cycle(146, { novel: 0.6, a: 0.4 }), groupOf)], [['novel', '60%'], ['general', '40%']]);
  assert.deepEqual([...groupTexts(cycle(0.3, { novel: 1 }), groupOf)], [['novel', '<1%']]);
  assert.deepEqual([...groupTexts(cycle(0, { novel: 1 }), groupOf)], []);
});

test('biggest first, and small projects are gathered for each group', () => {
  const list = parts(100, { chess: 0.5, novel: 0.44, cards: 0.01, a: 0.012, b: 0.013, c: 0.025 });
  assert.deepEqual(list.map(({ name, group }) => [name, group]), [['chess', 'games'], ['novel', 'novel'], ['c', 'general'], ['Other', 'general'], ['cards', 'games']]);
  near(sum(list.map(part => part.share)), 1);
});

test('no cycle, or an empty one, has no parts', () => {
  assert.deepEqual(partsOf(null, view), []);
  assert.deepEqual(parts(0, { novel: 1 }), []);
  assert.deepEqual(parts(40, {}), []);
});

test('use outside Claude Code is named, not shown as a project', () =>
  assert.deepEqual(parts(40, { '@outside': 1 }).map(({ name, group }) => [name, group]), [['Outside Claude Code', '@outside']]));

test('blocks fill the cycle\'s part of the cell exactly, each by its share', () => {
  for (const { percent, shares } of awkward(200)) for (const size of [{ w: 152, h: 84 }, { w: 30, h: 84 }]) {
    const level = Math.min(1, percent / 100);
    const placed = layOut(parts(percent, shares), { ...size, level });
    const used = Math.max(level, 0.04);
    near(sum(placed.map(({ w, h }) => w * h)), used);
    for (const { x, y, w, h, share } of placed) {
      near(w * h, share * used);
      assert.ok(x > -1e-9 && y > -1e-9 && x + w < 1 + 1e-9 && y + h < used + 1e-9);
    }
    for (const a of placed) for (const b of placed) {
      const apart = a === b || a.x + a.w <= b.x + 1e-9 || b.x + b.w <= a.x + 1e-9 || a.y + a.h <= b.y + 1e-9 || b.y + b.h <= a.y + 1e-9;
      assert.ok(apart, 'blocks overlap');
    }
  }
});

test('nothing to lay out is fine', () => assert.deepEqual(layOut([], { w: 100, h: 84, level: 0 }), []));

test('a glow starts where its group\'s blocks will be', () => {
  const homes = homesOf(layOut(parts(100, { chess: 0.5, novel: 0.5 }), { w: 152, h: 84, level: 1 }));
  assert.ok(homes.get('games').x < 0.5 && homes.get('novel').x > 0.5);
  for (const { x, y } of homes.values()) assert.ok(x >= 0 && x <= 1 && y >= 0 && y <= 1);
});

test('projects are ranked within their group by all they ever used', () => {
  const ranks = ranksOf([cycle(100, { chess: 0.2, cards: 0.3, a: 0.5 }), cycle(200, { chess: 1 }), cycle(10, { b: 1 })], groupOf);
  assert.deepEqual(Object.fromEntries(ranks), { chess: 0, cards: 1, a: 0, b: 1 });
});

test('a project keeps its step, unless a bigger one in the cycle has it', () => {
  const ranks = new Map([['a', 0], ['b', 1], ['f', 5], ['g', 6]]);
  const steps = shares => Object.fromEntries(stepsOf(partsOf(cycle(100, shares), { groupOf, ranks })));
  assert.deepEqual(steps({ b: 1 }), { b: 1 });
  assert.deepEqual(steps({ f: 0.6, a: 0.4 }), { a: 0, f: 1 });
  assert.deepEqual(steps({ f: 1 }), { f: 0 });
  const five = steps({ a: 0.2, b: 0.2, f: 0.2, g: 0.2, chess: 0.2 });
  assert.equal(new Set([five.a, five.b, five.f, five.g]).size, 4);
  assert.equal(five.chess, 0);
});
