import './env.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { owesRefund } from '../src/services/executor.js';
import { neverSent, outcomeUnknown, PayoutRejectedError } from '../src/services/payout.js';
import { snipe } from './fixtures.js';
import type { Deposit } from '../src/types.js';

const deposit: Deposit = { asset: 'XLM', amount: '600.0000000', xlmUsd: 0.17, destination: 'GVAULT', rail: 'fystack', memo: 'm', txHash: 'abc' };

test('a cancelled or failed snipe with a deposit gets it back', () => {
  assert.equal(owesRefund(snipe({ status: 'CANCELLED', deposit, refundKey: 'r1' })), true);
  assert.equal(owesRefund(snipe({ status: 'FAILED', deposit, refundKey: 'r1' })), true);
});

test('no refund without a deposit, twice, or while still watching', () => {
  assert.equal(owesRefund(snipe({ status: 'CANCELLED', refundKey: 'r1' })), false);
  assert.equal(owesRefund(snipe({ status: 'WATCHING', deposit, refundKey: 'r1' })), false);
  const refund = { provider: 'fystack' as const, status: 'SUCCESS' as const, idempotencyKey: 'r1', reference: 'x', asset: 'XLM', amount: '600', destination: 'GOWNER' };
  assert.equal(owesRefund(snipe({ status: 'CANCELLED', deposit, refundKey: 'r1', refund })), false);
});

test('a plan with every month started has nothing left to refund', () => {
  assert.equal(owesRefund(snipe({ kind: 'plan', status: 'CANCELLED', deposit, refundKey: 'r1' })), false);
  assert.equal(owesRefund(snipe({ kind: 'plan', status: 'CANCELLED', deposit, refundKey: 'r1', refundXlm: '200.0000000' })), true);
});

test('a timeout or server error is checked again, never written off', () => {
  assert.equal(outcomeUnknown(new Error('socket hang up')), true);
  assert.equal(outcomeUnknown({ statusCode: 503 }), true);
  assert.equal(outcomeUnknown({ status: 429 }), true);
  assert.equal(outcomeUnknown({ statusCode: 400 }), false);
  assert.equal(outcomeUnknown(new PayoutRejectedError('denied')), false);
});

test('only a clear no proves a payout never went out', () => {
  assert.equal(neverSent(new PayoutRejectedError('denied')), true);
  assert.equal(neverSent({ statusCode: 400, message: 'invalid amount' }), true);
  assert.equal(neverSent({ statusCode: 400, message: 'bad signature' }), false);
  assert.equal(neverSent({ statusCode: 500 }), false);
  assert.equal(neverSent(new Error('timeout')), false);
});
