import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { StrKey } from '@stellar/stellar-sdk';
import { canActFor, NEEDS_SIGN_IN } from '../services/auth.js';
import { getRate } from '../services/reflector.js';
import { cancelPlan, PlanError, splitShares, startNextMonth } from '../services/plans.js';
import { buildDeposit, DepositError, planDeposit, submitDeposit } from '../services/deposit.js';
import { isWallet } from '../services/passkey.js';
import { DEMO_MAX_AMOUNT, DEMO_PLAN_MAX_TOTAL, DemoLimitError, makeDemoRoom } from '../services/demo.js';
import { callerIp, limiter } from '../security.js';
import { executeSnipe, refundSnipe, SnipeStateError } from '../services/executor.js';
import { getSnipe, insertSnipe, listSnipes, transitionSnipe, updateSnipe } from '../store.js';
import { PAIRS, type Pair, type Recipient, type Snipe } from '../types.js';

export const snipesRouter = Router();

const MAX_AMOUNT = 10_000;
const MAX_SEND_BY_DAYS = 90;

// per visitor and day, so one person can't use up the demo for everyone
const guestMakes = limiter(15, 86_400_000);
const guestFires = limiter(10, 86_400_000);

// Everyone sees the demo list, so keep made-up rates and their made-up savings out of it.
const farOff = (target: number, rate: number) => Math.abs(target / rate - 1) > 0.2;
const FAR_OFF = "Demo targets have to be within 20% of today's rate.";

// what's still running, plus the last day's
function recentDemos(rows: Snipe[]) {
  const live = new Set(rows.filter((s) => s.status === 'WATCHING' || s.status === 'EXECUTING').map((s) => s.id));
  const dayAgo = Date.now() - 86_400_000;
  return rows.filter((s) => live.has(s.id) || (s.planId && live.has(s.planId)) || Date.parse(s.createdAt) > dayAgo);
}

type Body = Record<string, unknown>;

const str = (v: unknown, max = 120) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function parseRecipient(raw: unknown): Recipient | string {
  const r = (raw ?? {}) as Body;
  if (r.kind === 'stellar') {
    const address = str(r.address, 56).toUpperCase();
    return StrKey.isValidEd25519PublicKey(address) ? { kind: 'stellar', address } : 'Invalid Stellar address';
  }
  if (r.kind === 'bank') {
    const bank = str(r.bank, 60);
    const accountNumber = str(r.accountNumber, 34);
    const accountName = str(r.accountName, 80);
    if (!bank) return 'Bank is required';
    if (accountNumber.length < 4) return 'Account number is too short';
    if (accountName.length < 2) return 'Account holder is required';
    return { kind: 'bank', bank, accountNumber, accountName };
  }
  return 'Recipient kind must be "stellar" or "bank"';
}

function parseSnipe(body: Body): Omit<Snipe, 'id' | 'createdAt' | 'status' | 'idempotencyKey'> | string {
  const owner = str(body.owner, 56);
  if (!owner) return 'owner is required';
  if (owner !== 'guest' && !isWallet(owner)) return 'owner must be a Stellar address or "guest"';

  const pair = body.pair as Pair;
  if (!PAIRS.includes(pair)) return `pair must be one of ${PAIRS.join(', ')}`;

  if (body.kind === 'alert') {
    if (owner === 'guest') return 'Sign in to set rate alerts, so they have somewhere to go';
    const target = Number(body.targetRate);
    if (!Number.isFinite(target) || target <= 0) return 'targetRate must be a positive number';
    return { kind: 'alert', owner, pair, amount: 0, targetRate: target, recipient: { kind: 'stellar', address: owner } };
  }

  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0) return 'amount must be a positive number';
  if (amount > MAX_AMOUNT) return `amount can't exceed ${MAX_AMOUNT} USDC`;
  if (owner === 'guest' && amount > DEMO_MAX_AMOUNT) return `Demo snipes are capped at ${DEMO_MAX_AMOUNT} USDC. Sign in to send more from your own wallet.`;

  const targetRate = Number(body.targetRate);
  if (!Number.isFinite(targetRate) || targetRate <= 0) return 'targetRate must be a positive number';

  const recipient = parseRecipient(body.recipient);
  if (typeof recipient === 'string') return recipient;

  const isPlan = body.kind === 'plan';
  let plan: { months: number; windowDays: number } | undefined;
  if (isPlan) {
    const months = Number(body.months);
    const windowDays = Number(body.windowDays);
    if (!Number.isInteger(months) || months < 2 || months > 12) return 'months must be between 2 and 12';
    if (!Number.isInteger(windowDays) || windowDays < 1 || windowDays > 28) return 'windowDays must be between 1 and 28';
    if (amount * months > MAX_AMOUNT) return `a plan can't hold more than ${MAX_AMOUNT} USDC in total`;
    if (owner === 'guest' && amount * months > DEMO_PLAN_MAX_TOTAL) return `Demo plans are capped at ${DEMO_PLAN_MAX_TOTAL} USDC in total. Sign in to plan more.`;
    plan = { months, windowDays };
  }

  let sendBy: string | undefined;
  // a plan's deadline is per month, set from windowDays
  if (!isPlan && body.sendBy != null && body.sendBy !== '') {
    const t = Date.parse(String(body.sendBy));
    if (!Number.isFinite(t)) return 'sendBy must be a date';
    if (t < Date.now() + 60_000) return 'sendBy must be at least a minute from now';
    if (t > Date.now() + MAX_SEND_BY_DAYS * 86_400_000) return `sendBy can be at most ${MAX_SEND_BY_DAYS} days out`;
    sendBy = new Date(t).toISOString();
  }

  let floorRate: number | undefined;
  if (body.floorRate != null && body.floorRate !== '') {
    floorRate = Number(body.floorRate);
    if (!Number.isFinite(floorRate) || floorRate <= 0) return 'floorRate must be a positive number';
    if (floorRate >= targetRate) return 'floorRate has to be below the target rate';
  }

  return {
    kind: isPlan ? 'plan' : 'send',
    ...(plan ? { plan: { ...plan, cycle: 0 } } : {}),
    owner,
    pair,
    amount: Math.round(amount * 100) / 100,
    targetRate,
    recipient,
    sendBy,
    floorRate,
  };
}

snipesRouter.get('/', async (req, res, next) => {
  try {
    // only the guest demo list is public; a wallet's own list needs its session
    const owner = str(req.query.owner, 56) || 'guest';
    if (!(await canActFor(req, owner))) return void res.status(401).json(NEEDS_SIGN_IN);
    const rows = (await listSnipes()).filter((s) => s.owner === owner);
    res.json((owner === 'guest' ? recentDemos(rows) : rows).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  } catch (err) {
    next(err);
  }
});

snipesRouter.post('/', async (req, res, next) => {
  try {
    const parsed = parseSnipe((req.body ?? {}) as Body);
    if (typeof parsed === 'string') {
      res.status(400).json({ error: parsed });
      return;
    }
    if (!(await canActFor(req, parsed.owner))) return void res.status(401).json(NEEDS_SIGN_IN);
    if (parsed.owner === 'guest') {
      if (guestMakes(callerIp(req))) return void res.status(429).json({ error: "You've made a lot of demo snipes today. Sign in to keep going." });
      if (!(await makeDemoRoom(cancelPlan))) return void res.status(429).json({ error: 'The demo is busy right now. Try one of the snipes already watching, or sign in to make your own.' });
    }
    // best effort: a missing reference rate only means no savings line later
    const now = await getRate(parsed.pair).catch(() => null);
    if (parsed.owner === 'guest' && now && now.source !== 'fallback' && farOff(parsed.targetRate, now.value)) return void res.status(400).json({ error: FAR_OFF });
    const id = randomUUID();
    // a signed-in user funds the snipe from their own wallet before it goes live;
    // guest snipes stay an unfunded demo so the flow can be tried without an account
    const funded = parsed.owner !== 'guest' && parsed.kind !== 'alert';
    const snipe = await insertSnipe({
      ...parsed,
      id,
      status: funded ? 'AWAITING_DEPOSIT' : 'WATCHING',
      createdAt: new Date().toISOString(),
      idempotencyKey: randomUUID(),
      createdRate: now && now.source !== 'fallback' ? now.value : undefined,
      deposit: funded ? await planDeposit(id, parsed.kind === 'plan' ? parsed.amount * parsed.plan!.months : parsed.amount) : undefined,
    });
    if (snipe.kind === 'plan' && snipe.plan) {
      if (snipe.deposit) {
        const withShares = await updateSnipe(snipe.id, { plan: { ...snipe.plan, shares: splitShares(snipe.deposit.amount, snipe.plan.months) } });
        return void res.status(201).json(withShares);
      }
      // a guest plan is live right away, so start its first month now
      await startNextMonth(snipe.id);
      return void res.status(201).json(await getSnipe(snipe.id));
    }
    res.status(201).json(snipe);
  } catch (err) {
    if (err instanceof DepositError) {
      res.status(503).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// Change the target, deadline, stop-loss or recipient of a snipe that hasn't fired.
// The amount stays: it's already deposited. The swap only succeeds while the snipe
// is still waiting, so an edit can never land on a payout that's under way.
snipesRouter.patch('/:id', async (req, res, next) => {
  try {
    const snipe = await getSnipe(req.params.id);
    if (!snipe) return void res.status(404).json({ error: 'Snipe not found' });
    if (!(await canActFor(req, snipe.owner))) return void res.status(401).json(NEEDS_SIGN_IN);
    if (snipe.kind === 'plan') return void res.status(400).json({ error: "A plan can't be edited. Edit this month's snipe, or cancel the plan and make a new one." });
    const body = (req.body ?? {}) as Body;
    const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k);
    const parsed = parseSnipe({
      kind: snipe.kind,
      owner: snipe.owner,
      pair: snipe.pair,
      amount: snipe.amount,
      targetRate: has('targetRate') ? body.targetRate : snipe.targetRate,
      recipient: has('recipient') ? body.recipient : snipe.recipient,
      // null or '' clears a safety net
      sendBy: has('sendBy') ? body.sendBy : snipe.sendBy,
      floorRate: has('floorRate') ? body.floorRate : snipe.floorRate,
    });
    if (typeof parsed === 'string') return void res.status(400).json({ error: parsed });
    if (snipe.owner === 'guest' && has('targetRate') && snipe.createdRate && farOff(parsed.targetRate, snipe.createdRate)) return void res.status(400).json({ error: FAR_OFF });
    const updated = await transitionSnipe(snipe.id, ['AWAITING_DEPOSIT', 'WATCHING'], {
      targetRate: parsed.targetRate,
      recipient: parsed.recipient,
      sendBy: parsed.sendBy,
      floorRate: parsed.floorRate,
      editedAt: new Date().toISOString(),
    });
    if (!updated) {
      const now = await getSnipe(snipe.id);
      return void res.status(409).json({ error: `Snipe is ${now?.status.toLowerCase().replace('_', ' ') ?? 'gone'}, it can't be changed now` });
    }
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// the unsigned deposit payment, for the owner's wallet to sign
snipesRouter.get('/:id/deposit', async (req, res, next) => {
  try {
    const snipe = await getSnipe(req.params.id);
    if (!snipe) {
      res.status(404).json({ error: 'Snipe not found' });
      return;
    }
    if (!(await canActFor(req, snipe.owner))) return void res.status(401).json(NEEDS_SIGN_IN);
    if (snipe.status !== 'AWAITING_DEPOSIT') {
      res.status(409).json({ error: 'This snipe is not waiting for a deposit' });
      return;
    }
    res.json({ ...(await buildDeposit(snipe)), deposit: snipe.deposit });
  } catch (err) {
    if (err instanceof DepositError) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

snipesRouter.post('/:id/deposit', async (req, res, next) => {
  try {
    const snipe = await getSnipe(req.params.id);
    if (!snipe) {
      res.status(404).json({ error: 'Snipe not found' });
      return;
    }
    if (!(await canActFor(req, snipe.owner))) return void res.status(401).json(NEEDS_SIGN_IN);
    if (snipe.status !== 'AWAITING_DEPOSIT' || !snipe.deposit) {
      // a double submit of a deposit that already went through is fine
      if (snipe.deposit?.txHash) res.json(snipe);
      else res.status(409).json({ error: 'This snipe is not waiting for a deposit' });
      return;
    }
    const xdr = str((req.body as Body | undefined)?.signedXdr, 20_000);
    if (!xdr) {
      res.status(400).json({ error: 'signedXdr is required' });
      return;
    }
    const deposit = await submitDeposit(snipe, xdr, async (hash) => {
      await updateSnipe(snipe.id, { deposit: { ...snipe.deposit!, pendingHash: hash, pendingAt: new Date().toISOString() } });
    });
    const live = await transitionSnipe(snipe.id, 'AWAITING_DEPOSIT', { status: 'WATCHING', deposit, error: undefined });
    console.log(`[deposit] ${snipe.id} funded with ${deposit.amount} XLM (${deposit.txHash})`);
    if (snipe.kind === 'plan') await startNextMonth(snipe.id).catch(() => null);
    res.json(live ?? (await getSnipe(snipe.id)));
  } catch (err) {
    if (err instanceof DepositError) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// Demo mode for plans: start the next month now instead of waiting a month.
snipesRouter.post('/:id/next-month', async (req, res, next) => {
  try {
    const plan = await getSnipe(req.params.id);
    if (!plan || plan.kind !== 'plan') return void res.status(404).json({ error: 'Plan not found' });
    if (!(await canActFor(req, plan.owner))) return void res.status(401).json(NEEDS_SIGN_IN);
    const child = await startNextMonth(plan.id, true);
    res.json({ plan: await getSnipe(plan.id), started: child });
  } catch (err) {
    if (err instanceof PlanError) return void res.status(409).json({ error: err.message });
    next(err);
  }
});

// Demo mode: act as if the oracle just printed the target rate, then run the
// exact same execution path the worker uses.
snipesRouter.post('/:id/simulate', async (req, res, next) => {
  try {
    const snipe = await getSnipe(req.params.id);
    if (!snipe) {
      res.status(404).json({ error: 'Snipe not found' });
      return;
    }
    if (!(await canActFor(req, snipe.owner))) return void res.status(401).json(NEEDS_SIGN_IN);
    if (snipe.owner === 'guest' && snipe.kind !== 'alert' && snipe.status === 'WATCHING' && guestFires(callerIp(req))) {
      return void res.status(429).json({ error: "You've run a lot of demo payouts today. Sign in to keep going." });
    }
    const updated = await executeSnipe(snipe.id, { by: 'demo', reason: 'target', rate: snipe.targetRate });
    res.json(updated);
  } catch (err) {
    if (err instanceof DemoLimitError) return void res.status(429).json({ error: err.message });
    if (err instanceof SnipeStateError) {
      res.status(409).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// A watching snipe that was funded gets its deposit sent back.
snipesRouter.post('/:id/cancel', async (req, res, next) => {
  try {
    const target = await getSnipe(req.params.id);
    if (!target) return void res.status(404).json({ error: 'Snipe not found' });
    if (!(await canActFor(req, target.owner))) return void res.status(401).json(NEEDS_SIGN_IN);
    if (target.kind === 'plan') {
      const done = await cancelPlan(target);
      if (done) return void res.json(done);
      return void res.status(409).json({ error: 'This plan has already ended' });
    }
    const cancelled = await transitionSnipe(req.params.id, ['AWAITING_DEPOSIT', 'WATCHING'], {
      status: 'CANCELLED',
      cancelledAt: new Date().toISOString(),
      refundKey: randomUUID(),
    });
    if (cancelled) {
      res.json(cancelled.deposit?.txHash ? await refundSnipe(cancelled) : cancelled);
      return;
    }
    const snipe = await getSnipe(req.params.id);
    if (!snipe) res.status(404).json({ error: 'Snipe not found' });
    else res.status(409).json({ error: `Snipe is ${snipe.status.toLowerCase().replace('_', ' ')}, it can't be cancelled now` });
  } catch (err) {
    next(err);
  }
});
