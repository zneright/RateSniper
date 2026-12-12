import { usingDb } from '../db.js';
import { getSnipe, listSnipes, transitionSnipe, updateSnipe } from '../store.js';
import type { PayoutReceipt, Snipe, TriggerReason } from '../types.js';
import { executePayout, executeRefund, outcomeUnknown } from './payout.js';
import { describe } from './treasury.js';

export class SnipeStateError extends Error {}

interface Trigger {
  by: 'oracle' | 'demo';
  reason: TriggerReason;
  rate: number;
}

export async function executeSnipe(id: string, trigger: Trigger): Promise<Snipe> {
  // a plan never pays by itself; its monthly snipes do
  if ((await getSnipe(id))?.kind === 'plan') throw new SnipeStateError("A plan doesn't fire, its monthly snipes do");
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
      const message = describe(err);
      // time spent asleep or restarting doesn't count
      const age = Math.min(Date.now() - Date.parse(snipe.triggeredAt ?? snipe.createdAt), process.uptime() * 1000);
      if ((resumed || snipe.deposit?.txHash) && outcomeUnknown(err) && age < GIVE_UP_MS) {
        console.warn(`[exec] ${snipe.id} no answer yet, will retry: ${message}`);
        return (await updateSnipe(snipe.id, { error: `Payout not confirmed yet, retrying: ${message}` }))!;
      }
      console.error(`[exec] ${snipe.id} payout failed: ${message}`);
      return (await updateSnipe(snipe.id, { status: 'FAILED', error: message }))!;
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
    return done!;
  } finally {
    inFlight.delete(snipe.id);
  }
}

// Sends a cancelled snipe's deposit home. On failure the snipe keeps no refund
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
    return (await updateSnipe(snipe.id, { refund, pendingTxHash: undefined, error: undefined }))!;
  } catch (err) {
    const message = describe(err);
    console.error(`[refund] ${snipe.id} failed: ${message}`);
    return (await updateSnipe(snipe.id, { error: `Refund failed, retrying: ${message}` }))!;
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
