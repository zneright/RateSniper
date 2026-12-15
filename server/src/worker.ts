import cron from 'node-cron';
import { config } from './config.js';
import { confirmed } from './services/deposit.js';
import { executeSnipe, failSnipe, followRefund, isAbandoned, owesRefund, refundSnipe, resumeStuckSnipes, SnipeStateError } from './services/executor.js';
import { holdsEscrow, syncTakenBack } from './services/escrow.js';
import { settleLocals } from './services/local.js';
import { PayoutRejectedError, refreshPendingPayout } from './services/payout.js';
import { getRates } from './services/reflector.js';
import { finishCancelledPlans, runPlans } from './services/plans.js';
import { txSucceeded } from './services/treasury.js';
import { listSnipes, transitionSnipe, updateSnipe } from './store.js';
import type { Snipe, TriggerReason } from './types.js';

export const workerState = {
  enabled: config.worker.enabled,
  schedule: config.worker.cron,
  lastTickAt: null as string | null,
  lastTickMs: null as number | null,
  lastError: null as string | null,
  ticks: 0,
  executed: 0,
};

// Target first: if the rate is good and the deadline also passed, it's still a hit.
export function triggerFor(snipe: Snipe, rate: number): TriggerReason | null {
  if (rate >= snipe.targetRate) return 'target';
  if (snipe.floorRate !== undefined && rate <= snipe.floorRate) return 'stop-loss';
  if (snipe.sendBy && Date.now() >= Date.parse(snipe.sendBy)) return 'deadline';
  return null;
}

async function checkSnipes() {
  const watching = (await listSnipes()).filter((s) => s.status === 'WATCHING' && s.kind !== 'plan' && (s.kind === 'alert' || s.deposit?.txHash));
  if (watching.length === 0) return;

  const snap = await getRates({ force: true });

  for (const snipe of watching) {
    const rate = snap.rates.find((r) => r.pair === snipe.pair);
    // never fire on cached or hardcoded numbers, only on a fresh oracle read
    if (!rate || rate.source !== 'reflector') continue;
    const reason = triggerFor(snipe, rate.value);
    if (!reason) continue;

    try {
      const done = await executeSnipe(snipe.id, { by: 'oracle', reason, rate: rate.value });
      if (done.status === 'EXECUTED') workerState.executed++;
    } catch (err) {
      // someone pressed the demo button on it between our read and now
      if (!(err instanceof SnipeStateError)) throw err;
    }
  }
}

// true: landed, false: failed or not on the network, null: Horizon didn't answer
const depositLanded = (hash: string) => txSucceeded(hash).then((ok) => ok === true, () => null);

// A deposit we submitted but never saw confirm (timeout, restart) may still have
// landed. Unsigned ones are dropped once the deposit window passes.
async function reconcileDeposits() {
  const all = await listSnipes();
  const windowMs = config.payout.depositWindowMin * 60_000;
  for (const s of all.filter((s) => s.status === 'AWAITING_DEPOSIT' && s.deposit)) {
    const hash = s.deposit!.pendingHash;
    const landed = hash ? await depositLanded(hash) : false;
    if (landed) {
      await transitionSnipe(s.id, 'AWAITING_DEPOSIT', { status: 'WATCHING', deposit: confirmed(s.deposit!, hash!), error: undefined });
      console.log(`[deposit] ${s.id} confirmed late (${hash})`);
    } else if (landed === false && Date.now() - Date.parse(s.createdAt) > windowMs) {
      await transitionSnipe(s.id, 'AWAITING_DEPOSIT', {
        status: 'CANCELLED',
        cancelledAt: new Date().toISOString(),
        refundKey: crypto.randomUUID(),
        refundXlm: s.kind === 'plan' ? s.deposit!.amount : undefined,
        error: 'No deposit arrived, so this snipe was dropped',
      });
    }
  }

  // Cancelled while its deposit was still on the way: if it landed, it has to go back.
  // A signed deposit is only valid for 3 minutes, so after 10 a missing one never will.
  for (const s of all.filter((s) => s.status === 'CANCELLED' && s.deposit?.pendingHash && !s.deposit.txHash)) {
    const landed = await depositLanded(s.deposit!.pendingHash!);
    if (landed) await updateSnipe(s.id, { deposit: confirmed(s.deposit!, s.deposit!.pendingHash!), error: undefined });
    else if (landed === false && Date.now() - Date.parse(s.cancelledAt ?? s.createdAt) > 10 * 60_000) {
      await updateSnipe(s.id, { deposit: { ...s.deposit!, pendingHash: undefined } });
    }
  }
}

// cancelled or refused with money in the vault and no refund yet: try again
async function retryRefunds() {
  const owed = (await listSnipes()).filter((s) => owesRefund(s) && isAbandoned(s.id, s.cancelledAt ?? s.failedAt));
  for (const s of owed) await refundSnipe(s);
}

async function settlePending() {
  // FAILED + PENDING happens when a status check errored before; the withdrawal
  // itself may well have gone through, so keep asking Fystack.
  const pending = (await listSnipes()).filter(
    (s) => (s.status === 'EXECUTED' || s.status === 'FAILED') && s.payout?.status === 'PENDING',
  );
  for (const snipe of pending) {
    try {
      const receipt = await refreshPendingPayout(snipe);
      if (receipt) await updateSnipe(snipe.id, { status: 'EXECUTED', payout: receipt, error: undefined });
    } catch (err) {
      if (err instanceof PayoutRejectedError) {
        const failed = await failSnipe(snipe, err.message);
        if (failed && owesRefund(failed)) await refundSnipe(failed);
      } else {
        console.warn(`[worker] couldn't check payout for ${snipe.id}, will retry:`, (err as Error).message);
      }
    }
  }
}

async function settleRefunds() {
  const pending = (await listSnipes()).filter((s) => (s.status === 'CANCELLED' || s.status === 'FAILED') && s.refund?.status === 'PENDING');
  for (const snipe of pending) {
    try {
      await followRefund(snipe);
    } catch (err) {
      if (err instanceof PayoutRejectedError) {
        // drop the receipt so retryRefunds sends it again under a fresh key
        await updateSnipe(snipe.id, { refund: undefined, refundKey: crypto.randomUUID(), ...(snipe.status === 'CANCELLED' && { error: err.message }) });
      } else {
        console.warn(`[worker] couldn't check refund for ${snipe.id}, will retry:`, (err as Error).message);
      }
    }
  }
}

// Senders can empty the escrow contract without us. Looked up every ten checks, since a payout
// finds out by itself.
async function findTakenBack() {
  if (workerState.ticks % 10 !== 0) return;
  await syncTakenBack((await listSnipes()).filter(holdsEscrow)).catch((err) => console.warn('[escrow] check failed, will retry:', (err as Error).message));
}

let ticking = false;

export async function tick() {
  // the check at startup can still be running when the first scheduled one is due
  if (ticking) return;
  ticking = true;
  const started = Date.now();
  try {
    await resumeStuckSnipes();
    await reconcileDeposits();
    await finishCancelledPlans();
    await findTakenBack();
    await checkSnipes();
    await runPlans();
    await settlePending();
    // not awaited: waiting on Gaian shouldn't hold up the next rate check
    void settleLocals().catch((err) => console.warn('[gaian] check failed:', (err as Error).message));
    await retryRefunds();
    await settleRefunds();
    workerState.lastError = null;
  } catch (err) {
    workerState.lastError = (err as Error).message;
    console.error('[worker] tick failed:', err);
  } finally {
    ticking = false;
    workerState.ticks++;
    workerState.lastTickAt = new Date().toISOString();
    workerState.lastTickMs = Date.now() - started;
  }
}

export async function startWorker() {
  if (!config.worker.enabled) {
    console.log('[worker] disabled (WORKER_ENABLED=false)');
    return;
  }
  cron.schedule(config.worker.cron, tick, { name: 'snipe-worker', noOverlap: true });
  console.log(`[worker] watching snipes on "${config.worker.cron}"`);
  void tick();
}
