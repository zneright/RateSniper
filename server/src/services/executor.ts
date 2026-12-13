import { randomUUID } from 'node:crypto';
import { usingDb } from '../db.js';
import { claimForward, getSnipe, listSnipes, markTakenBack, transitionSnipe, updateSnipe } from '../store.js';
import type { PayoutReceipt, Snipe, TriggerReason } from '../types.js';
import { TakenBackError } from './escrow.js';
import { FORWARD_TTL_MS, forwardXlm, isPasskeyWallet, returnXlm } from './passkey.js';
import { followLocal, inTurn } from './local.js';
import { executePayout, executeRefund, explorerTx, neverSent, outcomeUnknown, PayoutRejectedError, refreshPendingPayout } from './payout.js';
import { describe, txSucceeded } from './treasury.js';

export class SnipeStateError extends Error {}

interface Trigger {
  by: 'oracle' | 'demo';
  reason: TriggerReason;
  rate: number;
}

export async function executeSnipe(id: string, trigger: Trigger): Promise<Snipe> {
  // a plan never pays by itself; its monthly snipes do
  const found = await getSnipe(id);
  if (found?.kind === 'plan') throw new SnipeStateError("A plan doesn't fire, its monthly snipes do");
  // the one rule everything else rests on: money only leaves against a deposit that landed
  if (found?.status === 'WATCHING' && found.kind !== 'alert' && !found.deposit?.txHash) throw new SnipeStateError('This snipe was never funded');
  const claimed = await transitionSnipe(id, 'WATCHING', {
    status: 'EXECUTING',
    triggeredBy: trigger.by,
    triggerReason: trigger.reason,
    triggeredAt: new Date().toISOString(),
    executedRate: trigger.rate,
  });

  if (!claimed) {
    const current = await getSnipe(id);
    if (!current) throw new SnipeStateError('Snipe not found');
    if (current.status === 'AWAITING_DEPOSIT') throw new SnipeStateError('Snipe is still waiting for its deposit');
    throw new SnipeStateError(`Snipe is already ${current.status.toLowerCase()}`);
  }

  console.log(`[exec] ${claimed.id} ${claimed.pair} ${trigger.reason} at ${trigger.rate} (${trigger.by})`);
  // an alert has nothing to send: telling the owner is the whole job
  if (claimed.kind === 'alert') {
    return (await updateSnipe(claimed.id, { status: 'ALERTED', executedAt: new Date().toISOString() }))!;
  }
  return pay(claimed);
}

// Payouts and refunds this process is sending right now, so the worker leaves them alone.
const inFlight = new Set<string>();

// During a deploy the old server may still be finishing a payout the new one can see.
// Give it this long before treating the payout as abandoned. A file has one owner, so no wait.
const HANDOVER_MS = usingDb ? 90_000 : 0;
export const isAbandoned = (id: string, since: string | undefined) =>
  !inFlight.has(id) && Date.now() - Date.parse(since ?? '1970-01-01') >= HANDOVER_MS;

// How long an unanswered payout is retried before it's reported as failed.
const GIVE_UP_MS = 60 * 60_000;

async function pay(snipe: Snipe, resumed = false): Promise<Snipe> {
  const out = await attempt(snipe, resumed);
  return owesRefund(out) ? refundSnipe(out) : out;
}

// The payout is over and nothing was sent, so a funded snipe gets its deposit back.
export function failSnipe(snipe: Snipe, message: string): Promise<Snipe | undefined> {
  return updateSnipe(snipe.id, {
    status: 'FAILED',
    failedAt: new Date().toISOString(),
    error: message,
    // clear the dead payout, or its hash and status would be mistaken for the refund's
    payout: undefined,
    pendingTxHash: undefined,
    refundKey: snipe.deposit?.txHash ? randomUUID() : undefined,
  });
}

export const owesRefund = (s: Snipe) =>
  Boolean(s.deposit?.txHash && s.refundKey && !s.refund) &&
  (s.status === 'CANCELLED' || s.status === 'FAILED') &&
  // a plan cancelled after every month started has nothing left to give back
  (s.kind !== 'plan' || Boolean(s.refundXlm));

// Whether a treasury payout nobody confirmed is known to be dead. Its transaction expires after 30 seconds.
async function treasuryPayoutDead(id: string) {
  const hash = (await getSnipe(id))?.pendingTxHash;
  return !hash || (await txSucceeded(hash).then((ok) => ok !== true, () => false));
}

async function attempt(snipe: Snipe, resumed: boolean): Promise<Snipe> {
  inFlight.add(snipe.id);
  try {
    let receipt: PayoutReceipt;
    try {
      receipt = await executePayout(snipe, {
        onSigned: async (hash) => {
          await updateSnipe(snipe.id, { pendingTxHash: hash });
        },
        onQuoted: async (xlm) => {
          await updateSnipe(snipe.id, { quotedXlm: xlm });
        },
      });
    } catch (err) {
      if (err instanceof TakenBackError) return (await markTakenBack(snipe.id, 0n, false)) ?? (await getSnipe(snipe.id))!;
      const message = describe(err);
      // time spent asleep or restarting doesn't count
      const age = Math.min(Date.now() - Date.parse(snipe.triggeredAt ?? snipe.createdAt), process.uptime() * 1000);
      const funded = snipe.deposit?.txHash ? snipe.deposit : undefined;
      const keepAsking = funded
        ? !neverSent(err) &&
          // Fystack can always say what became of a withdrawal, so never give up on someone's deposit
          (funded.rail === 'fystack' || age < GIVE_UP_MS || !(await treasuryPayoutDead(snipe.id)))
        : resumed && outcomeUnknown(err) && age < GIVE_UP_MS;
      if (keepAsking) {
        console.warn(`[exec] ${snipe.id} no answer yet, will retry: ${message}`);
        return (await updateSnipe(snipe.id, { error: `Payout not confirmed yet, retrying: ${message}` }))!;
      }
      console.error(`[exec] ${snipe.id} payout failed: ${message}`);
      return (await failSnipe(snipe, message))!;
    }
    // Outside the catch: the money has moved. If this save fails the snipe stays in
    // EXECUTING, and the worker picks the same transfer up again.
    const done = await updateSnipe(snipe.id, {
      status: 'EXECUTED',
      executedAt: new Date().toISOString(),
      payout: receipt,
      pendingTxHash: undefined,
      error: undefined,
    });
    console.log(`[exec] ${snipe.id} paid via ${receipt.provider} ${receipt.txHash ?? receipt.reference}`);
    // the family's payment follows on its own, nobody has to wait here for them
    if (receipt.status === 'SUCCESS') void followLocal(snipe.id).then(() => returnIfUnpaid(snipe.id));
    return done!;
  } finally {
    inFlight.delete(snipe.id);
  }
}

// Sends the deposit of a cancelled or refused snipe home. On failure the snipe keeps no refund
// receipt and the worker tries again; the refund key keeps retries from paying twice.
export async function refundSnipe(snipe: Snipe): Promise<Snipe> {
  if (inFlight.has(snipe.id)) return snipe;
  inFlight.add(snipe.id);
  try {
    const refund = await executeRefund(snipe, {
      onSigned: async (hash) => {
        await updateSnipe(snipe.id, { pendingTxHash: hash });
      },
    });
    console.log(`[refund] ${snipe.id} ${refund.amount} XLM back to ${snipe.owner} (${refund.txHash ?? refund.reference})`);
    return await settleRefund(snipe, refund);
  } catch (err) {
    if (err instanceof TakenBackError) return (await markTakenBack(snipe.id, 0n, false)) ?? (await getSnipe(snipe.id))!;
    const message = describe(err);
    console.error(`[refund] ${snipe.id} failed: ${message}`);
    return (await updateSnipe(snipe.id, {
      ...(snipe.status === 'CANCELLED' && { error: `Refund failed, retrying: ${message}` }),
      // that withdrawal is dead and its key would only replay it, so the next try needs a new one
      ...(err instanceof PayoutRejectedError && { refundKey: randomUUID() }),
    }))!;
  } finally {
    inFlight.delete(snipe.id);
  }
}

// Records a refund that left the vault. For a passkey wallet it's only halfway: the money is
// with the relay account now, and the refund stays pending until it's passed on.
async function settleRefund(snipe: Snipe, sent: PayoutReceipt): Promise<Snipe> {
  // a failed snipe keeps the reason it failed
  const clear = { pendingTxHash: undefined, ...(snipe.status === 'CANCELLED' && { error: undefined }) };
  if (!isPasskeyWallet(snipe.owner) || sent.destination === snipe.owner) return (await updateSnipe(snipe.id, { refund: sent, ...clear }))!;
  const refund: PayoutReceipt = { ...sent, status: 'PENDING', destination: snipe.owner, relayTxHash: sent.txHash, txHash: undefined, explorerUrl: undefined };
  const saved = (await updateSnipe(snipe.id, { refund, ...clear }))!;
  return sent.txHash ? forwardRefund(saved) : saved;
}

async function forwardRefund(snipe: Snipe): Promise<Snipe> {
  const refund = snipe.refund!;
  const done = async (hash: string) => {
    console.log(`[refund] ${snipe.id} ${refund.amount} XLM passed on to ${snipe.owner} (${hash})`);
    return (await updateSnipe(snipe.id, { refund: { ...refund, status: 'SUCCESS', txHash: hash, explorerUrl: explorerTx(hash), note: 'Deposit returned' } }))!;
  };
  try {
    const last = snipe.forwardTxHash;
    if (last) {
      const landed = await txSucceeded(last);
      if (landed) return await done(last);
      // it can still land until it expires
      if (landed === null && Date.now() - Date.parse(snipe.forwardAt!) < FORWARD_TTL_MS) return snipe;
    }
    const claim = async (hash: string) => {
      if (!(await claimForward(snipe.id, last, hash))) throw new Error('already being passed on');
    };
    return await done(
      refund.fromPayoutAccount
        ? await inTurn(() => returnXlm(snipe.owner, refund.amount, claim))
        : await forwardXlm(snipe.owner, refund.amount, claim),
    );
  } catch (err) {
    console.warn(`[refund] ${snipe.id} not passed on yet, will retry: ${describe(err)}`);
    return snipe;
  }
}

// The local payment was turned down on the spot: send the deposit home now, not on the next check.
async function returnIfUnpaid(id: string) {
  const s = await getSnipe(id).catch(() => undefined);
  if (s?.refund?.fromPayoutAccount && s.refund.status === 'PENDING') await followRefund(s);
}

// worker: move a pending refund along
export async function followRefund(snipe: Snipe): Promise<void> {
  if (inFlight.has(snipe.id)) return;
  inFlight.add(snipe.id);
  try {
    if (snipe.refund?.relayTxHash) {
      await forwardRefund(snipe);
      return;
    }
    const sent = await refreshPendingPayout(snipe, snipe.refund);
    if (sent) await settleRefund(snipe, sent);
  } finally {
    inFlight.delete(snipe.id);
  }
}

// After a crash a snipe can be left in EXECUTING. Retrying is safe: the treasury
// path checks the saved tx hash first, and Fystack replays the idempotency key.
export async function resumeStuckSnipes() {
  const stuck = (await listSnipes()).filter((s) => s.status === 'EXECUTING' && isAbandoned(s.id, s.triggeredAt));
  for (const s of stuck) {
    console.log(`[exec] resuming ${s.id} left mid-payout`);
    await pay(s, true);
  }
}
