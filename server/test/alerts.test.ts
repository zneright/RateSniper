import './env.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertFor } from '../src/services/alerts.js';
import { snipe } from './fixtures.js';
import type { PayoutReceipt } from '../src/types.js';

const payout: PayoutReceipt = { provider: 'fystack', status: 'SUCCESS', idempotencyKey: 'k', reference: 'r', asset: 'USDC', amount: '100', destination: 'G', explorerUrl: 'https://stellar.expert/explorer/testnet/tx/abc' };

test('tells the sender when the payout is sent, with what they gained', () => {
  const before = snipe({ status: 'EXECUTING', createdRate: 58.2 });
  const after = snipe({ status: 'EXECUTED', payout, executedRate: 58.5, createdRate: 58.2, triggerReason: 'target' });
  const msg = alertFor(before, after)!;
  assert.match(msg, /Target hit, payout sent/);
  assert.match(msg, /\+₱30\.00/);
  assert.match(msg, /GCash ••4567/);
  assert.match(msg, /#\/r\/snp_test/);
});

test('sends nothing when nothing changed', () => {
  assert.equal(alertFor(snipe(), snipe()), null);
});

test('a failed payout says the deposit is coming back', () => {
  const msg = alertFor(snipe(), snipe({ status: 'FAILED', error: 'Payout could not be sent', refundKey: 'r' }))!;
  assert.match(msg, /Snipe failed/);
  assert.match(msg, /deposit is on its way back/);
});

test('names from users are escaped in Telegram messages', () => {
  const bad = snipe({ recipient: { kind: 'bank', bank: '<b>Bank</b>', accountNumber: '12345678', accountName: 'x' } });
  const msg = alertFor({ ...bad, status: 'EXECUTING' }, { ...bad, status: 'EXECUTED', payout, executedRate: 58.5 })!;
  assert.match(msg, /&lt;b&gt;Bank/);
});

test('speaks the language the sender picked', () => {
  const msg = alertFor(snipe(), snipe({ status: 'FAILED', error: 'Payout could not be sent' }), 'es')!;
  assert.doesNotMatch(msg, /Snipe failed/);
});
