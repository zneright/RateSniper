import cron from 'node-cron';
import { config } from './config.js';
import { executeSnipe, resumeStuckSnipes, SnipeStateError } from './services/executor.js';
import { PayoutRejectedError, refreshPendingPayout } from './services/payout.js';
import { getRates } from './services/reflector.js';
import { listSnipes, updateSnipe } from './store.js';

export const workerState = {
  enabled: config.worker.enabled,
  schedule: config.worker.cron,
  lastTickAt: null as string | null,
  lastTickMs: null as number | null,
  lastError: null as string | null,
  ticks: 0,
  executed: 0,
};

async function checkSnipes() {
  const watching = (await listSnipes()).filter((s) => s.status === 'WATCHING');
  if (watching.length === 0) return;

  const snap = await getRates({ force: true });

  for (const snipe of watching) {
    const rate = snap.rates.find((r) => r.pair === snipe.pair);
    // never fire on cached or hardcoded numbers, only on a fresh oracle read
    if (!rate || rate.source !== 'reflector') continue;
    if (rate.value < snipe.targetRate) continue;

    try {
      const done = await executeSnipe(snipe.id, { by: 'oracle', rate: rate.value });
      if (done.status === 'EXECUTED') workerState.executed++;
    } catch (err) {
      // someone pressed the demo button on it between our read and now
      if (!(err instanceof SnipeStateError)) throw err;
    }
  }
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
        await updateSnipe(snipe.id, { status: 'FAILED', error: err.message });
      } else {
        console.warn(`[worker] couldn't check payout for ${snipe.id}, will retry:`, (err as Error).message);
      }
    }
  }
}

export async function tick() {
  const started = Date.now();
  try {
    await checkSnipes();
    await settlePending();
    workerState.lastError = null;
  } catch (err) {
    workerState.lastError = (err as Error).message;
    console.error('[worker] tick failed:', err);
  } finally {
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
  await resumeStuckSnipes();
  cron.schedule(config.worker.cron, tick, { name: 'snipe-worker', noOverlap: true });
  console.log(`[worker] watching snipes on "${config.worker.cron}"`);
  void tick();
}
