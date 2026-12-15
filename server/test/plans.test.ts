import './env.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addMonths, splitShares } from '../src/services/plans.js';

const stroops = (xlm: string) => BigInt(xlm.replace('.', ''));

test('monthly shares add up to the deposit exactly', () => {
  for (const [total, months] of [['100.0000000', 3], ['7.0000001', 6], ['1234.5678901', 12]] as const) {
    const shares = splitShares(total, months);
    assert.equal(shares.length, months);
    assert.equal(shares.map(stroops).reduce((a, b) => a + b), stroops(total));
  }
});

test('the leftover goes on the last month', () => {
  assert.deepEqual(splitShares('10.0000000', 3), ['3.3333333', '3.3333333', '3.3333334']);
});

test('the 31st moves to the last day of a shorter month', () => {
  assert.equal(addMonths('2027-01-31T09:00:00.000Z', 1), '2027-02-28T09:00:00.000Z');
  assert.equal(addMonths('2028-01-31T09:00:00.000Z', 1), '2028-02-29T09:00:00.000Z');
  assert.equal(addMonths('2026-12-15T00:00:00.000Z', 2), '2027-02-15T00:00:00.000Z');
});
