import './env.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromStored, seal, sealing, toStored, unseal } from '../src/seal.js';
import { snipe } from './fixtures.js';

test('recipients are encrypted before they are stored', () => {
  assert.equal(sealing, true);
  const s = snipe();
  const stored = toStored(s);
  assert.doesNotMatch(JSON.stringify(stored), /09171234567|Maria/);
  assert.deepEqual(fromStored(stored), s);
});

test("one row's recipient can't be moved to another row", () => {
  const sealed = seal('secret', 'snp_a');
  assert.equal(unseal(sealed, 'snp_a'), 'secret');
  assert.throws(() => unseal(sealed, 'snp_b'));
});

test('a changed byte is caught', () => {
  const raw = Buffer.from(seal('secret', 'snp_a'), 'base64url');
  raw[raw.length - 1] ^= 1;
  assert.throws(() => unseal(raw.toString('base64url'), 'snp_a'));
});
