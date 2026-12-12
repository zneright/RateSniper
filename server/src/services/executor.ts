import { getSnipe, listSnipes, transitionSnipe, updateSnipe } from '../store.js';
import type { Snipe, TriggerReason } from '../types.js';
import { executePayout, executeRefund } from './payout.js';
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

async function pay(snipe: Snipe): Promise<Snipe> {
  try {
    const receipt = await executePayout(snipe, {
      onSigned: async (hash) => {
        await updateSnipe(snipe.id, { pendingTxHash: hash });
      },
    });
    const done = await updateSnipe(snipe.id, {
      status: 'EXECUTED',
      executedAt: new Date().toISOString(),
      payout: receipt,
      pendingTxHash: undefined,
      error: undefined,
    });
    console.log(`[exec] ${snipe.id} paid via ${receipt.provider} ${receipt.txHash ?? receipt.reference}`);
    return done!;
  } catch (err) {
    const message = describe(err);
    console.error(`[exec] ${snipe.id} payout failed: ${message}`);
    const failed = await updateSnipe(snipe.id, { status: 'FAILED', error: message });
    return failed!;
  }
}

// Sends a cancelled snipe's deposit home. On failure the snipe keeps no refund
// receipt and the worker tries again; the refund key keeps retries from paying twice.
export async function refundSnipe(snipe: Snipe): Promise<Snipe> {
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
  }
}

// After a crash a snipe can be left in EXECUTING. Retrying is safe: the treasury
// path checks the saved tx hash first, and Fystack replays the idempotency key.
export async function resumeStuckSnipes() {
  const stuck = (await listSnipes()).filter((s) => s.status === 'EXECUTING');
  for (const s of stuck) {
    console.log(`[exec] resuming ${s.id} left mid-payout`);
    await pay(s);
  }
}
