import './env.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { triggerFor } from '../src/worker.js';
import { snipe } from './fixtures.js';

const past = new Date(Date.now() - 60_000).toISOString();
const future = new Date(Date.now() + 86_400_000).toISOString();

test('sends when the rate reaches the target', () => {
  assert.equal(triggerFor(snipe(), 58.5), 'target');
  assert.equal(triggerFor(snipe(), 59.1), 'target');
});

test('keeps waiting below the target with no safety nets', () => {
  assert.equal(triggerFor(snipe(), 58.49), null);
});

test('stop-loss sends when the rate falls to the lowest rate', () => {
  const s = snipe({ floorRate: 57 });
  assert.equal(triggerFor(s, 57), 'stop-loss');
  assert.equal(triggerFor(s, 56.2), 'stop-loss');
  assert.equal(triggerFor(s, 57.01), null);
});

test('deadline sends once the last day has passed', () => {
  assert.equal(triggerFor(snipe({ sendBy: past }), 58), 'deadline');
  assert.equal(triggerFor(snipe({ sendBy: future }), 58), null);
});

test('a hit target wins over a passed deadline', () => {
  assert.equal(triggerFor(snipe({ sendBy: past, floorRate: 57 }), 60), 'target');
});
