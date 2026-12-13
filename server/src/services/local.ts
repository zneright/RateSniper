import { randomUUID } from 'node:crypto';
import { Networks, StrKey, Transaction, TransactionBuilder } from '@stellar/stellar-sdk';
import { config, gaianConfigured } from '../config.js';
import { getSnipe, listSnipes, updateLocal } from '../store.js';
import type { LocalPayout, Snipe } from '../types.js';
import { gaian, refusedBy, STELLAR_CHAIN, type GaianReply } from './gaian.js';
import { explorerTx } from './payout.js';
import { describe, neverLanded, settlementKey, submitTx, txSucceeded } from './treasury.js';

// how long a payment that can't be placed is retried
const GIVE_UP_MS = 30 * 60_000;

const PESOS_NOT_PAID = "Gaian couldn't pay the pesos, so your deposit is coming back.";

const COMPLETED = 10;
const ENDED = new Set([20, 21, 22]);

const open = (s: Snipe) =>
  s.status === 'EXECUTED' &&
  s.payout?.status === 'SUCCESS' &&
  s.recipient.kind === 'bank' &&
  Boolean(s.recipient.qr) &&
  s.local?.status !== 'COMPLETED' &&
  s.local?.status !== 'FAILED';

const busy = new Set<string>();

// Gaian builds each payment on our account's next sequence number, so they go out one at a time.
// Deposits going home leave from the same account, so they take a turn too.
let queue: Promise<unknown> = Promise.resolve();
export function inTurn<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task);
  queue = run.catch(() => undefined);
  return run;
}

// Starts or continues the peso side of a paid snipe. Safe to call any number of times.
export async function followLocal(id: string): Promise<void> {
  if (!gaianConfigured || busy.has(id)) return;
  busy.add(id);
  try {
    await advance(id);
  } catch (err) {
    console.warn(`[gaian] ${id} not settled yet, will retry: ${describe(err)}`);
  } finally {
    busy.delete(id);
  }
}

export async function settleLocals() {
  if (!gaianConfigured) return;
  await Promise.all((await listSnipes()).filter(open).map((s) => followLocal(s.id)));
}

async function advance(id: string) {
  // two rounds: pay, then follow the order
  for (let i = 0; i < 2; i++) {
    const s = await getSnipe(id);
    if (!s || !open(s)) return;
    const l = s.local;
    if (l?.txHash) {
      const landed = await txSucceeded(l.txHash);
      if (landed) return follow(s, l);
      // it can still land until it expires
      if (!(await neverLanded(l.txHash, l.expiresAt!))) return;
      if (tooOld(l)) return void (await giveBack(s, l, 'The payment to Gaian did not go through'));
    }
    await inTurn(() => pay(s, l?.txHash));
  }
}

const tooOld = (l: LocalPayout) => Date.now() - Date.parse(l.startedAt) > GIVE_UP_MS;

// Gaian never got paid, so the money is still in our payout account: the snipe failed and the
// deposit goes home. The worker sends it. Refused if another server paid Gaian meanwhile.
async function giveBack(s: Snipe, l: LocalPayout, why: string) {
  if (!(await settlementKey())) return fail(s, l, why);
  console.warn(`[gaian] ${s.id} pesos not paid, returning the deposit: ${why}`);
  const p = s.payout!;
  const now = new Date().toISOString();
  return updateLocal(
    s.id,
    s.local?.txHash,
    { ...l, status: 'FAILED', error: why, doneAt: now },
    {
      status: 'FAILED',
      failedAt: now,
      error: PESOS_NOT_PAID,
      payout: undefined,
      refundKey: randomUUID(),
      refund: {
        provider: 'stellar-testnet',
        status: 'PENDING',
        idempotencyKey: p.idempotencyKey,
        reference: p.reference,
        asset: p.asset,
        amount: p.amount,
        destination: s.owner,
        relayTxHash: p.txHash,
        fromPayoutAccount: true,
      },
    },
  );
}

async function fail(s: Snipe, l: LocalPayout, why: string) {
  console.warn(`[gaian] ${s.id} peso payout failed: ${why}`);
  return updateLocal(s.id, s.local?.txHash, { ...l, status: 'FAILED', error: why, doneAt: new Date().toISOString() });
}

async function pay(s: Snipe, previous: string | undefined) {
  if (s.recipient.kind !== 'bank' || !s.recipient.qr) return;
  const l: LocalPayout = { provider: 'gaian', status: 'PAYING', startedAt: s.local?.startedAt ?? new Date().toISOString() };
  const stop = async (r: GaianReply) => {
    if (!refusedBy(r) && !tooOld(l)) throw new Error(r.message);
    await giveBack(s, l, refusedBy(r) ? `Gaian refused it: ${r.message}` : "Gaian didn't answer");
  };
  if (!s.local && !(await updateLocal(s.id, undefined, l))) return;

  const key = await settlementKey();
  if (!key) return void (await fail(s, l, 'No key for the payout account'));

  // exactly what the snipe promised at the rate it fired
  const pesos = Math.round(s.amount * s.executedRate! * 100) / 100;
  const quote = await gaian('POST', '/api/v2/quote', {
    qrString: s.recipient.qr,
    amount: pesos,
    chainId: STELLAR_CHAIN,
    settlementCurrency: 'USDC',
    userId: config.gaian.userId,
    fromAddress: key.publicKey(),
  });
  if (!quote.ok) return stop(quote);
  const q = quote.data;
  if (q.fiatCurrency !== 'PHP' || Number(q.fiatAmount) !== pesos) return void (await giveBack(s, l, 'Gaian quoted a different amount'));

  const order = await gaian('POST', '/api/v2/orders', { quoteId: q.quoteId, sourceAsset: 'XLM' });
  if (!order.ok) return stop(order);

  const { tx, problem } = checkPayment(order.data, { payer: key.publicKey(), usdc: q.settlementAmount, maxXlm: Number(s.deposit!.amount) });
  if (!tx) return void (await giveBack(s, l, problem));
  tx.sign(key);
  const hash = Buffer.from(tx.hash()).toString('hex');

  const claimed = await updateLocal(s.id, previous, {
    ...l,
    amount: pesos,
    currency: 'PHP',
    rate: Number(q.exchangeRate),
    feeUsd: Math.max(0, Math.round((Number(q.settlementAmount) - Number(q.settlementBaseUsd)) * 100) / 100),
    usdc: q.settlementAmount,
    orderId: order.data.orderId,
    txHash: hash,
    expiresAt: new Date(Number(tx.timeBounds!.maxTime) * 1000).toISOString(),
  });
  // another server is already paying this one
  if (!claimed) return;
  await submitTx(tx).catch((err) => console.warn(`[gaian] ${s.id} payment not confirmed: ${describe(err)}`));
}

// Never sign what Gaian sends without checking it's exactly the order: one testnet payment, from
// us, to the order's address, for the quoted USDC, with its memo, costing no more than the snipe brought in.
export function checkPayment(order: any, want: { payer: string; usdc: string; maxXlm: number }): { tx: Transaction; problem?: undefined } | { tx?: undefined; problem: string } {
  let tx: Transaction;
  try {
    const parsed = TransactionBuilder.fromXDR(order.encodedTransaction, Networks.TESTNET);
    if (!(parsed instanceof Transaction)) throw new Error('fee bump');
    tx = parsed;
  } catch {
    return { problem: 'Gaian sent a payment we could not read' };
  }
  const op = tx.operations[0];
  const memo = tx.memo.type === 'text' && tx.memo.value != null ? Buffer.from(tx.memo.value).toString('utf8') : '';
  const expires = Number(tx.timeBounds?.maxTime ?? 0) * 1000;
  const same =
    tx.operations.length === 1 &&
    op.type === 'pathPaymentStrictReceive' &&
    tx.source === want.payer &&
    (!op.source || op.source === want.payer) &&
    Number(tx.fee) <= 100_000 &&
    op.sendAsset.isNative() &&
    op.destAsset.getCode() === 'USDC' &&
    op.destAsset.getIssuer() === config.payout.usdcIssuer &&
    StrKey.isValidEd25519PublicKey(order.depositAddress) &&
    op.destination === order.depositAddress &&
    op.destination !== want.payer &&
    Number(want.usdc) > 0 &&
    Number(op.destAmount) === Number(want.usdc) &&
    Boolean(order.memo) &&
    memo === order.memo &&
    expires > Date.now() &&
    expires < Date.now() + 10 * 60_000;
  if (!same) return { problem: "Gaian's payment didn't match the order, so we didn't send it" };
  if (!(Number((op as { sendMax: string }).sendMax) <= want.maxXlm)) return { problem: 'It would cost more than this snipe deposited' };
  return { tx };
}

// Our payment landed. Tell Gaian, then wait for the pesos.
async function follow(s: Snipe, l: LocalPayout) {
  for (let i = 0; i < 8; i++) {
    if (i) await new Promise((r) => setTimeout(r, 2500));
    const order = await gaian('GET', `/api/v2/orders/${encodeURIComponent(l.orderId!)}`);
    if (!order.ok) continue;
    const status = Number(order.data.status);
    if (status === COMPLETED) {
      console.log(`[gaian] ${s.id} ${l.amount} PHP done (${l.orderId})`);
      await updateLocal(s.id, l.txHash, { ...l, status: 'COMPLETED', explorerUrl: explorerTx(l.txHash!), doneAt: new Date().toISOString(), error: undefined });
      return;
    }
    if (ENDED.has(status)) return void (await fail(s, { ...l, explorerUrl: explorerTx(l.txHash!) }, `Gaian order ${order.data.statusLabel}`));
    if (l.status !== 'PROCESSING') {
      const next: LocalPayout = { ...l, status: 'PROCESSING', explorerUrl: explorerTx(l.txHash!) };
      if (!(await updateLocal(s.id, l.txHash, next))) return;
      l = next;
    }
    // it only starts once they've seen our payment
    if (status <= 1) {
      const v = await gaian('POST', `/api/v2/orders/${encodeURIComponent(l.orderId!)}/verify`, { transactionHash: l.txHash });
      if (v.ok && Number(v.data.status) === 2) return void (await fail(s, l, `Gaian did not accept the payment: ${v.data.message ?? v.data.reasonCode ?? 'no reason given'}`));
    }
  }
}
