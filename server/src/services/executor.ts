import { getSnipe, listSnipes, transitionSnipe, updateSnipe } from '../store.js';
import type { Snipe } from '../types.js';
import { executePayout } from './payout.js';
import { describe } from './treasury.js';

export class SnipeStateError extends Error {}

interface Trigger {
  by: 'oracle' | 'demo';
  rate: number;
}

export async function executeSnipe(id: string, trigger: Trigger): Promise<Snipe> {
  const claimed = await transitionSnipe(id, 'WATCHING', {
    status: 'EXECUTING',
    triggeredBy: trigger.by,
    triggeredAt: new Date().toISOString(),
    executedRate: trigger.rate,
  });

  if (!claimed) {
    const current = await getSnipe(id);
    if (!current) throw new SnipeStateError('Snipe not found');
    throw new SnipeStateError(`Snipe is already ${current.status.toLowerCase()}`);
  }

  console.log(`[exec] ${claimed.id} ${claimed.pair} >= ${claimed.targetRate} hit at ${trigger.rate} (${trigger.by})`);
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

// After a crash a snipe can be left in EXECUTING. Retrying is safe: the treasury
// path checks the saved tx hash first, and Fystack replays the idempotency key.
export async function resumeStuckSnipes() {
  const stuck = (await listSnipes()).filter((s) => s.status === 'EXECUTING');
  for (const s of stuck) {
    console.log(`[exec] resuming ${s.id} left mid-payout`);
    await pay(s);
  }
}
