import { randomUUID } from 'node:crypto';
import { claimPlanMonth, getSnipe, listSnipes, transitionSnipe } from '../store.js';
import type { Snipe } from '../types.js';
import { refundSnipe } from './executor.js';
import { getRate } from './reflector.js';

const STROOPS = 10_000_000n;
const toStroops = (xlm: string) => {
  const [whole, frac = ''] = xlm.split('.');
  return BigInt(whole) * STROOPS + BigInt((frac + '0000000').slice(0, 7));
};
const toXlm = (stroops: bigint) => `${stroops / STROOPS}.${(stroops % STROOPS).toString().padStart(7, '0')}`;

// Even shares in stroops, with the leftover on the last month, so they add up to the deposit exactly.
export function splitShares(totalXlm: string, months: number): string[] {
  const total = toStroops(totalXlm);
  const base = total / BigInt(months);
  return Array.from({ length: months }, (_, i) => toXlm(i === months - 1 ? total - base * BigInt(months - 1) : base));
}

export function addMonths(iso: string, n: number) {
  const d = new Date(iso);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  // the 31st becomes the last day of a shorter month
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString();
}

const LIVE = new Set<Snipe['status']>(['AWAITING_DEPOSIT', 'WATCHING', 'EXECUTING']);

export class PlanError extends Error {}

const childrenOf = async (planId: string) => (await listSnipes()).filter((s) => s.planId === planId);

// Starts the plan's next month if it's due (or right away with force, for the demo button).
export async function startNextMonth(planId: string, force = false): Promise<Snipe | null> {
  const plan = await getSnipe(planId);
  if (!plan || plan.kind !== 'plan' || !plan.plan) throw new PlanError('Plan not found');
  if (plan.status !== 'WATCHING') {
    if (force) throw new PlanError(plan.status === 'AWAITING_DEPOSIT' ? 'The plan is still waiting for its deposit' : 'This plan has ended');
    return null;
  }
  const p = plan.plan;
  const children = await childrenOf(plan.id);
  if (children.some((c) => LIVE.has(c.status))) {
    if (force) throw new PlanError("This month's snipe is still running. Let it fire or cancel it first.");
    return null;
  }
  if (p.cycle >= p.months) {
    await transitionSnipe(plan.id, 'WATCHING', { status: 'EXECUTED', executedAt: new Date().toISOString() });
    if (force) throw new PlanError('All months of this plan have run');
    return null;
  }
  if (!force && p.nextStartAt && Date.now() < Date.parse(p.nextStartAt)) return null;

  const now = new Date();
  const month = p.cycle + 1;
  const startedAt = p.startedAt ?? now.toISOString();
  const rate = await getRate(plan.pair).catch(() => null);
  const share = p.shares?.[p.cycle];
  const child: Snipe = {
    id: `${plan.id}-m${month}`,
    kind: 'send',
    planId: plan.id,
    month,
    owner: plan.owner,
    pair: plan.pair,
    amount: plan.amount,
    targetRate: plan.targetRate,
    recipient: plan.recipient,
    demoId: plan.demoId,
    floorRate: plan.floorRate,
    // each month watches for its window, then sends at the market rate
    sendBy: new Date(now.getTime() + p.windowDays * 86_400_000).toISOString(),
    status: 'WATCHING',
    createdAt: now.toISOString(),
    idempotencyKey: randomUUID(),
    createdRate: rate && rate.source !== 'fallback' ? rate.value : undefined,
    deposit: plan.deposit && share ? { ...plan.deposit, amount: share, pendingHash: undefined, ...(plan.deposit.escrow && { escrow: { ...plan.deposit.escrow, part: p.cycle } }) } : undefined,
  };
  const started = await claimPlanMonth(plan.id, p.cycle, child, {
    plan: { ...p, cycle: month, startedAt, nextStartAt: addMonths(startedAt, month) },
  });
  if (!started && force) throw new PlanError('That month was just started');
  if (started) console.log(`[plan] ${plan.id} month ${month}/${p.months} started`);
  return started ?? null;
}

// worker: start months that are due, close plans whose last month is done
export async function runPlans() {
  const plans = (await listSnipes()).filter((s) => s.kind === 'plan' && s.status === 'WATCHING');
  for (const plan of plans) {
    try {
      await startNextMonth(plan.id);
    } catch (err) {
      if (!(err instanceof PlanError)) console.warn(`[plan] ${plan.id}:`, (err as Error).message);
    }
  }
}

// A crash can land between cancelling a plan and cancelling its running month.
export async function finishCancelledPlans() {
  const all = await listSnipes();
  const cancelled = new Set(all.filter((s) => s.kind === 'plan' && s.status === 'CANCELLED').map((s) => s.id));
  for (const s of all) {
    if (s.planId && cancelled.has(s.planId) && s.status === 'WATCHING') await cancelMonth(s.id);
  }
}

const cancelMonth = (id: string) =>
  transitionSnipe(id, ['AWAITING_DEPOSIT', 'WATCHING'], {
    status: 'CANCELLED',
    cancelledAt: new Date().toISOString(),
    refundKey: randomUUID(),
  });

// Cancels the plan and the month that's running, and refunds what hasn't been used:
// the running month's share through its own snipe, the months never started through the plan.
export async function cancelPlan(plan: Snipe): Promise<Snipe | undefined> {
  // counted from the row as it's cancelled: a month that starts a moment earlier takes its
  // share along, and refunding that share here too would pay it back twice
  const cancelled = await transitionSnipe(plan.id, ['AWAITING_DEPOSIT', 'WATCHING'], (now) => {
    const unused = now.plan?.shares?.slice(now.plan.cycle) ?? [];
    return {
      status: 'CANCELLED',
      cancelledAt: new Date().toISOString(),
      refundKey: randomUUID(),
      refundXlm: unused.length ? toXlm(unused.reduce((sum, x) => sum + toStroops(x), 0n)) : undefined,
      // the months that started used the parts before this one
      ...(now.deposit?.escrow && { deposit: { ...now.deposit, escrow: { ...now.deposit.escrow, part: now.plan?.cycle ?? 0 } } }),
    };
  });
  if (!cancelled) return undefined;

  for (const child of await childrenOf(plan.id)) {
    const c = await cancelMonth(child.id);
    if (c?.deposit?.txHash) await refundSnipe(c);
  }
  return cancelled.deposit?.txHash && cancelled.refundXlm ? refundSnipe(cancelled) : cancelled;
}
