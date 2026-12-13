import { randomUUID } from 'node:crypto';
import { Networks, StrKey, Transaction, TransactionBuilder } from '@stellar/stellar-sdk';
import { config, gaianConfigured } from '../config.js';
import { getSnipe, listSnipes, updateLocal } from '../store.js';
import { PAIR_INFO, type LocalPayout, type Snipe } from '../types.js';
import { IdentityError, senderFor } from './identity.js';
import { gaian, refusedBy, STELLAR_CHAIN, type GaianReply } from './gaian.js';
import { explorerTx } from './payout.js';
import { describe, neverLanded, settlementKey, submitTx, txSucceeded } from './treasury.js';

// how long a payment that can't be placed is retried
const GIVE_UP_MS = 30 * 60_000;

const NOT_PAID = "Gaian couldn't pay your family, so your deposit is coming back.";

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

// Starts or continues the last step of a paid snipe. Safe to call any number of times.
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

// The family wasn't paid, so the snipe failed and the deposit goes home from our payout account.
// The worker sends it. Refused if another server paid Gaian or settled it meanwhile.
async function giveBack(s: Snipe, l: LocalPayout, why: string) {
  if (!(await settlementKey())) return fail(s, l, why);
  console.warn(`[gaian] ${s.id} family not paid, returning the deposit: ${why}`);
  const p = s.payout!;
  const now = new Date().toISOString();
  return updateLocal(
    s.id,
    s.local?.txHash,
    { ...l, status: 'FAILED', error: why, doneAt: now },
    {
      status: 'FAILED',
      failedAt: now,
      error: NOT_PAID,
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

// Gaian took our payment and then failed for good. The sender gets their money back either way,
// so this one comes out of our pocket, up to a limit a day.
async function coverRefund(s: Snipe, l: LocalPayout, why: string) {
  const since = Date.now() - 24 * 3_600_000;
  const spent = (await listSnipes())
    .filter((x) => x.local?.coveredByUs && Date.parse(x.local.doneAt ?? '') > since)
    .reduce((sum, x) => sum + Number(x.refund?.amount ?? 0), 0);
  if (spent + Number(s.payout!.amount) <= config.gaian.refundLimitXlm) return giveBack(s, { ...l, coveredByUs: true }, why);
  if (l.status === 'HELD') return;
  console.error(`[gaian] ${s.id} refund of ${s.payout!.amount} XLM is over the daily limit, raise GAIAN_REFUND_LIMIT_XLM to send it: ${why}`);
  return updateLocal(s.id, l.txHash, { ...l, status: 'HELD', error: why });
}

async function fail(s: Snipe, l: LocalPayout, why: string) {
  console.warn(`[gaian] ${s.id} local payout failed: ${why}`);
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

  // looked up now, not when the snipe was made: a check can pass or be turned down in between
  let sender: Awaited<ReturnType<typeof senderFor>>;
  try {
    sender = await senderFor(s.owner, s.pair, s.demoId ?? true);
  } catch (err) {
    if (!(err instanceof IdentityError) || (err.unknown && !tooOld(l))) throw err;
    return void (await giveBack(s, l, err.message));
  }

  // exactly what the snipe promised at the rate it fired
  const { quote: currency } = PAIR_INFO[s.pair];
  const amount = Math.round(s.amount * s.executedRate! * 100) / 100;
  const quote = await gaian('POST', '/api/v2/quote', {
    qrString: s.recipient.qr,
    amount,
    chainId: STELLAR_CHAIN,
    settlementCurrency: 'USDC',
    userId: sender.userId,
    fromAddress: key.publicKey(),
  });
  if (!quote.ok) return stop(quote);
  const q = quote.data;
  if (q.fiatCurrency !== currency || Number(q.fiatAmount) !== amount) return void (await giveBack(s, l, 'Gaian quoted a different amount'));

  const order = await gaian('POST', '/api/v2/orders', { quoteId: q.quoteId, sourceAsset: 'XLM' });
  if (!order.ok) return stop(order);

  const { tx, problem } = checkPayment(order.data, { payer: key.publicKey(), usdc: q.settlementAmount, maxXlm: Number(s.deposit!.amount) });
  if (!tx) return void (await giveBack(s, l, problem));
  tx.sign(key);
  const hash = Buffer.from(tx.hash()).toString('hex');

  const claimed = await updateLocal(s.id, previous, {
    ...l,
    amount,
    currency,
    sharedId: sender.shared || undefined,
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

// Our payment landed. Tell Gaian, then wait for the family to be paid.
async function follow(s: Snipe, l: LocalPayout) {
  for (let i = 0; i < 8; i++) {
    if (i) await new Promise((r) => setTimeout(r, 2500));
    const order = await gaian('GET', `/api/v2/orders/${encodeURIComponent(l.orderId!)}`);
    if (!order.ok) continue;
    const status = Number(order.data.status);
    if (status === COMPLETED) {
      console.log(`[gaian] ${s.id} ${l.amount} ${l.currency} done (${l.orderId})`);
      await updateLocal(s.id, l.txHash, { ...l, status: 'COMPLETED', explorerUrl: explorerTx(l.txHash!), doneAt: new Date().toISOString(), error: undefined });
      return;
    }
    if (ENDED.has(status)) return void (await inTurn(() => coverRefund(s, { ...l, explorerUrl: explorerTx(l.txHash!) }, `Gaian order ${order.data.statusLabel}`)));
    if (l.status === 'PAYING') {
      const next: LocalPayout = { ...l, status: 'PROCESSING', explorerUrl: explorerTx(l.txHash!) };
      if (!(await updateLocal(s.id, l.txHash, next))) return;
      l = next;
    }
    // it only starts once they've seen our payment
    if (status <= 1) {
      const v = await gaian('POST', `/api/v2/orders/${encodeURIComponent(l.orderId!)}/verify`, { transactionHash: l.txHash });
      // The order normally ends by itself after this. If it never does, stop waiting.
      if (v.ok && Number(v.data.status) === 2) {
        const why = `Gaian did not accept the payment: ${v.data.message ?? v.data.reasonCode ?? 'no reason given'}`;
        if (tooOld(l)) return void (await inTurn(() => coverRefund(s, l, why)));
        console.warn(`[gaian] ${s.id} ${why}`);
      }
    }
  }
}
