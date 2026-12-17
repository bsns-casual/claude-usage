import { test } from 'node:test';
import assert from 'node:assert/strict';
import { priceModel, weigh } from '../src/prices.js';

const none = { in: 0, cw5: 0, cw1: 0, cr: 0, out: 0 };

test('weighs by price', () => assert.equal(weigh({ model: 'claude-opus-5-5', in: 0, cw5: 0, cw1: 0, cr: 1e6, out: 1e6 }), 20.2));

test('each kind of token has its own price', () => {
  const at = kind => weigh({ ...none, model: 'claude-opus-4-8', [kind]: 1e6 });
  assert.deepEqual(['in', 'cw5', 'cw1', 'cr', 'out'].map(at), [5, 6.25, 10, 0.5, 25]);
});

test('Haiku 5.5 costs more once its prompt passes 100,000 tokens', () => {
  const haiku = { ...none, model: 'claude-haiku-5-5', out: 1e6 };
  assert.equal(weigh({ ...haiku, cr: 1e5 }), 0.501);
  assert.equal(weigh({ ...haiku, in: 1, cr: 1e5 }).toFixed(4), '2.5050');
});

test('ignores a date suffix', () =>
  assert.deepEqual(priceModel('claude-haiku-4-5-20251001'), { key: 'claude-haiku-4-5', known: true }));

test('an unknown model uses the newest of its family', () =>
  assert.deepEqual(priceModel('claude-opus-6'), { key: 'claude-opus-5-5', known: false }));

test('an unknown family uses Opus 5.5', () =>
  assert.deepEqual(priceModel('claude-new-1'), { key: 'claude-opus-5-5', known: false }));

test('a missing model name does not throw', () =>
  assert.deepEqual(priceModel(undefined), { key: 'claude-opus-5-5', known: false }));
