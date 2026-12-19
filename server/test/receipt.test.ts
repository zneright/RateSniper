import './env.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publicReceipt } from '../src/routes/receipts.js';
import { snipe } from './fixtures.js';
import type { Deposit, Snipe } from '../src/types.js';

const SENDER = 'GSENDERADDRESSXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX';
const deposit: Deposit = {
  asset: 'XLM',
  amount: '600.0000000',
  xlmUsd: 0.17,
  destination: 'CESCROW',
  rail: 'fystack',
  memo: 'm',
  txHash: 'deposithash',
  escrow: { contract: 'CESCROW', id: 'ab', part: 0, sent: { kind: 'release', hash: 'releasehash', at: '2026-12-13T15:25:37.000Z' }, released: 'x' },
};
const paid = (over: Partial<Snipe> = {}) =>
  snipe({
    owner: SENDER,
    status: 'EXECUTED',
    deposit,
    executedRate: 59,
    triggeredAt: '2026-12-13T15:25:35.000Z',
    executedAt: '2026-12-13T15:25:42.000Z',
    recipient: { kind: 'bank', bank: 'GCash', accountNumber: '09171234567', accountName: 'Maria Santos', qr: '000201' },
    payout: { provider: 'fystack', status: 'SUCCESS', idempotencyKey: 'k', reference: 'r', asset: 'XLM', amount: '600.0000000', destination: 'GSETTLE', txHash: 'fystackhash', explorerUrl: 'https://x/fystackhash' },
    local: { provider: 'gaian', status: 'COMPLETED', startedAt: '2026-12-13T15:25:43.000Z', amount: 5900, txHash: 'gaianhash', explorerUrl: 'https://x/gaianhash', doneAt: '2026-12-13T15:25:50.000Z', error: 'kept private' },
    ...over,
  });

test('a receipt shows every step of the payout, with its time', () => {
  const r = publicReceipt(paid());
  assert.deepEqual(r.release, { txHash: 'releasehash', explorerUrl: 'https://stellar.expert/explorer/testnet/tx/releasehash', at: '2026-12-13T15:25:37.000Z' });
  assert.equal(r.triggeredAt, '2026-12-13T15:25:35.000Z');
  assert.equal(r.payout.txHash, 'fystackhash');
  assert.equal(r.local?.txHash, 'gaianhash');
  assert.equal(r.local?.doneAt, '2026-12-13T15:25:50.000Z');
});

test('a receipt never shows the sender, the deposit or why a payout failed', () => {
  const text = JSON.stringify(publicReceipt(paid()));
  assert.ok(!text.includes(SENDER));
  assert.ok(!text.includes('deposithash'));
  assert.ok(!text.includes('09171234567'));
  assert.ok(!text.includes('kept private'));
  assert.ok(!text.includes('Santos'));
});

test('a deposit that went back is not shown as released', () => {
  const back = { ...deposit, escrow: { ...deposit.escrow!, sent: { kind: 'refund' as const, hash: 'refundhash', at: '2026-12-13T15:30:00.000Z' } } };
  assert.equal(publicReceipt(paid({ deposit: back })).release, undefined);
  assert.equal(publicReceipt(paid({ deposit: { ...deposit, escrow: undefined } })).release, undefined);
});
