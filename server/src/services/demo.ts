import { Horizon } from '@stellar/stellar-sdk';
import { config } from '../config.js';
import { listSnipes, transitionSnipe } from '../store.js';
import type { Snipe } from '../types.js';
import { vaultAddress } from './deposit.js';
import { getRate } from './reflector.js';

// Guest snipes are unfunded, so their payouts come out of the shared vault. These limits
// hold however a snipe fires: the demo button, a deadline or the worker.
export const DEMO_MAX_AMOUNT = 5;
export const DEMO_PLAN_MAX_TOTAL = 15;
const DAILY_TOTAL = 150; // USDC, all visitors together
const MAX_LIVE = 40;
const MIN_AGE_MS = 10 * 60_000;
const SPARE_XLM = 50; // account reserve and fees

const horizon = new Horizon.Server(config.payout.horizonUrl);

export class DemoLimitError extends Error {}

const live = (s: Snipe) => s.status === 'WATCHING' || s.status === 'EXECUTING';
const firedAt = (s: Snipe) => Date.parse(s.triggeredAt ?? '') || 0;

// deposits in the vault that still belong to someone
export function owedXlm(all: Snipe[]): number {
  let sum = 0;
  for (const s of all) {
    if (!s.deposit?.txHash) continue;
    if (s.kind === 'plan' && live(s)) sum += (s.plan?.shares ?? []).slice(s.plan?.cycle).reduce((a, x) => a + Number(x), 0);
    else if (live(s)) sum += Number(s.deposit.amount);
    else if ((s.status === 'CANCELLED' || s.status === 'FAILED') && s.refundKey && !s.refund) sum += Number(s.refundXlm ?? (s.kind === 'plan' ? 0 : s.deposit.amount));
  }
  return sum;
}

async function vaultXlm(): Promise<number | null> {
  try {
    const account = await horizon.loadAccount(await vaultAddress());
    return Number(account.balances.find((b) => b.asset_type === 'native')?.balance ?? 0);
  } catch {
    return null; // the daily total still applies
  }
}

async function check(snipe: Snipe) {
  const all = await listSnipes();
  const since = Date.now() - 86_400_000;
  const spent = all
    .filter((s) => s.owner === 'guest' && (s.status === 'EXECUTED' || s.status === 'EXECUTING') && s.kind !== 'plan' && firedAt(s) > since)
    .reduce((sum, s) => sum + s.amount, 0);
  if (spent + snipe.amount > DAILY_TOTAL) throw new DemoLimitError('The demo has paid out its limit for today. Sign in to fund your own snipe.');

  const [balance, rate] = await Promise.all([vaultXlm(), getRate('XLM/USD')]);
  if (balance !== null && balance - snipe.amount / rate.value < owedXlm(all) + SPARE_XLM) {
    throw new DemoLimitError('The demo wallet is running low. Sign in to fund your own snipe.');
  }
}

// One at a time, so a burst can't all pass the check before any of it is counted.
let queue: Promise<unknown> = Promise.resolve();
export function withinDemoLimit<T>(snipe: Snipe, claim: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    await check(snipe);
    return claim();
  });
  queue = run.catch(() => undefined);
  return run;
}

// Abandoned demo snipes would fill the list for good, so the oldest one makes room.
export async function makeDemoRoom(cancelPlan: (plan: Snipe) => Promise<unknown>): Promise<boolean> {
  const guests = (await listSnipes()).filter((s) => s.owner === 'guest' && s.status === 'WATCHING');
  if (guests.length < MAX_LIVE) return true;
  const oldest = guests.find((s) => !s.planId);
  if (!oldest || Date.now() - Date.parse(oldest.createdAt) < MIN_AGE_MS) return false;
  if (oldest.kind === 'plan') await cancelPlan(oldest);
  else await transitionSnipe(oldest.id, 'WATCHING', { status: 'CANCELLED', cancelledAt: new Date().toISOString(), error: 'Closed to make room for newer demo snipes' });
  return true;
}
