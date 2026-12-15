import './env.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Account, Asset, Keypair, Memo, Networks, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import { config } from '../src/config.js';
import { checkPayment } from '../src/services/local.js';

const payer = Keypair.random().publicKey();
const depositAddress = Keypair.random().publicKey();
const USDC = new Asset('USDC', config.payout.usdcIssuer);

function order(over: { destination?: string; destAmount?: string; sendMax?: string; memo?: string; expiresIn?: number; extraOp?: boolean } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const b = new TransactionBuilder(new Account(payer, '100'), {
    fee: '100',
    networkPassphrase: Networks.TESTNET,
    timebounds: { minTime: 0, maxTime: now + (over.expiresIn ?? 120) },
  })
    .addOperation(
      Operation.pathPaymentStrictReceive({
        sendAsset: Asset.native(),
        sendMax: over.sendMax ?? '60',
        destination: over.destination ?? depositAddress,
        destAsset: USDC,
        destAmount: over.destAmount ?? '10',
        path: [],
      }),
    )
    .addMemo(Memo.text(over.memo ?? 'order-123'));
  if (over.extraOp) b.addOperation(Operation.payment({ destination: Keypair.random().publicKey(), asset: Asset.native(), amount: '1' }));
  return { encodedTransaction: b.build().toXDR(), depositAddress, memo: 'order-123' };
}

const want = { payer, usdc: '10', maxXlm: 80 };

test('signs a payment that matches the order exactly', () => {
  assert.ok(checkPayment(order(), want).tx);
});

test('refuses a payment to a different address', () => {
  assert.match(checkPayment(order({ destination: Keypair.random().publicKey() }), want).problem!, /didn't match/);
});

test('refuses a different amount or memo', () => {
  assert.ok(checkPayment(order({ destAmount: '11' }), want).problem);
  assert.ok(checkPayment(order({ memo: 'someone-else' }), want).problem);
});

test('refuses a payment with a hidden extra operation', () => {
  assert.ok(checkPayment(order({ extraOp: true }), want).problem);
});

test('refuses a payment that costs more than the deposit', () => {
  assert.match(checkPayment(order({ sendMax: '81' }), want).problem!, /cost more/);
});

test('refuses an expired payment or one valid for too long', () => {
  assert.ok(checkPayment(order({ expiresIn: -5 }), want).problem);
  assert.ok(checkPayment(order({ expiresIn: 3600 }), want).problem);
});

test('refuses something that is not a transaction', () => {
  assert.match(checkPayment({ encodedTransaction: 'not-xdr', depositAddress, memo: 'order-123' }, want).problem!, /could not read/);
});
