import { randomUUID } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { StrKey } from '@stellar/stellar-sdk';
import { config, gaianConfigured } from '../config.js';
import { approvedBy, NEEDS_APPROVAL } from '../services/approval.js';
import { AuthError, canActFor, NEEDS_SIGN_IN } from '../services/auth.js';
import { confirmed, depositChallenge, missingPasskey, PASSKEY_FIRST } from '../services/confirm.js';
import { getRate } from '../services/reflector.js';
import { cancelPlan, PlanError, splitShares, startNextMonth } from '../services/plans.js';
import { buildDeposit, DepositError, planDeposit, submitDeposit, vaultAddress } from '../services/deposit.js';
import { syncTakenBack } from '../services/escrow.js';
import { checkQr } from '../services/gaian.js';
import { IdentityError, senderFor } from '../services/identity.js';
import { profileOf } from '../services/profile.js';
import { QrError, readQr } from '../services/qr.js';
import { isPasskeyWallet, isWallet, NotSent, relayAddress } from '../services/passkey.js';
import { settlementAddress } from '../services/treasury.js';
import { executeSnipe, refundSnipe, SnipeStateError } from '../services/executor.js';
import { claimDeposit, getSnipe, insertSnipe, listSnipes, releaseDeposit, transitionSnipe } from '../store.js';
import { PAIRS, type Pair, type Recipient, type Snipe } from '../types.js';

export const snipesRouter = Router();

const MAX_AMOUNT = 10_000;
const MAX_SEND_BY_DAYS = 90;
const MAX_OPEN = 50;

type Body = Record<string, unknown>;

const str = (v: unknown, max = 120) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function parseRecipient(raw: unknown, pair: Pair): Recipient | string {
  const r = (raw ?? {}) as Body;
  if (r.kind === 'stellar') {
    const address = str(r.address, 56).toUpperCase();
    return StrKey.isValidEd25519PublicKey(address) ? { kind: 'stellar', address } : 'Invalid Stellar address';
  }
  if (r.kind === 'bank' && r.qr) {
    const qr = str(r.qr, 512);
    try {
      // who gets paid comes from the code itself, never from what was typed next to it
      const to = readQr(qr, pair);
      return { kind: 'bank', bank: to.bank, accountNumber: to.account, accountName: to.name, qr };
    } catch (err) {
      return (err as Error).message;
    }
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
  if (!isWallet(owner)) return 'owner must be a Stellar address';

  const pair = body.pair as Pair;
  if (!PAIRS.includes(pair)) return `pair must be one of ${PAIRS.join(', ')}`;

  if (body.kind === 'alert') {
    const target = Number(body.targetRate);
    if (!Number.isFinite(target) || target <= 0) return 'targetRate must be a positive number';
    return { kind: 'alert', owner, pair, amount: 0, targetRate: target, recipient: { kind: 'stellar', address: owner } };
  }

  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount < 0.01) return 'amount must be at least 0.01 USDC';
  if (amount > MAX_AMOUNT) return `amount can't exceed ${MAX_AMOUNT} USDC`;

  const targetRate = Number(body.targetRate);
  if (!Number.isFinite(targetRate) || targetRate <= 0) return 'targetRate must be a positive number';

  const recipient = parseRecipient(body.recipient, pair);
  if (typeof recipient === 'string') return recipient;

  const isPlan = body.kind === 'plan';
  let plan: { months: number; windowDays: number } | undefined;
  if (isPlan) {
    const months = Number(body.months);
    const windowDays = Number(body.windowDays);
    if (!Number.isInteger(months) || months < 2 || months > 12) return 'months must be between 2 and 12';
    if (!Number.isInteger(windowDays) || windowDays < 1 || windowDays > 28) return 'windowDays must be between 1 and 28';
    if (amount * months > MAX_AMOUNT) return `a plan can't hold more than ${MAX_AMOUNT} USDC in total`;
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

// a payout to the vault itself would just disappear into everyone's deposits
const OWN_VAULT = "That's one of RateSniper's own accounts. Enter the address of the person you're paying.";
// Asks our payout partner whether it can pay this code, and who it pays, before anyone
// deposits. A string back is what's wrong with it.
async function resolveQr(r: Recipient, pair: Pair): Promise<Recipient | string> {
  if (r.kind !== 'bank' || !r.qr) return r;
  if (!gaianConfigured) return 'QR payouts are not set up on this server';
  return checkQr(r.qr, pair).then(
    (to) => ({ ...r, bank: to.bank, accountNumber: to.account, accountName: to.name }),
    (err) => {
      if (err instanceof QrError) return err.message;
      throw err;
    },
  );
}
// Says no before the deposit, not after it. On the demo a lookup that fails is let through:
// the payout asks again, and returns the deposit if the answer is no.
async function idProblem(owner: string, r: Recipient, pair: Pair, demoId: boolean): Promise<{ status: number; error: string; code: 'id-check' } | undefined> {
  if (r.kind !== 'bank' || !r.qr) return undefined;
  try {
    await senderFor(owner, pair, demoId);
  } catch (err) {
    if (!(err instanceof IdentityError)) throw err;
    if (err.unknown && config.demo) return undefined;
    return { status: err.unknown ? 503 : 403, error: err.message, code: 'id-check' };
  }
}
async function paysVault(r: Recipient) {
  if (r.kind !== 'stellar') return false;
  // the vault is the one that matters; not knowing the others is no reason to turn someone away
  const ours = await Promise.all([vaultAddress(), settlementAddress().catch(() => null), relayAddress().catch(() => null)]);
  return ours.includes(r.address);
}

const PROFILE_FIRST = { error: 'Fill in your name and country on your Profile first.', code: 'profile' };
const DEMO_OFF = { error: 'Demo mode is off on this server' };
const demoOnly: RequestHandler<{ id: string }> = (_req, res, next) => (config.demo ? next() : void res.status(403).json(DEMO_OFF));

const sameRecipient = (a: Recipient, b: Recipient) =>
  a.kind === 'stellar' || b.kind === 'stellar'
    ? a.kind === 'stellar' && b.kind === 'stellar' && a.address === b.address
    : a.qr || b.qr
      ? a.qr === b.qr
      : a.bank === b.bank && a.accountNumber === b.accountNumber && a.accountName === b.accountName;

snipesRouter.get('/', async (req, res, next) => {
  try {
    const owner = str(req.query.owner, 56);
    if (!(await canActFor(req, owner))) return void res.status(401).json(NEEDS_SIGN_IN);
    const rows = (await listSnipes()).filter((s) => s.owner === owner);
    res.json(rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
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
    if (parsed.kind !== 'alert') {
      if (!(await profileOf(parsed.owner))) return void res.status(403).json(PROFILE_FIRST);
      if (await missingPasskey(parsed.owner)) return void res.status(403).json(PASSKEY_FIRST);
    }
    if (await paysVault(parsed.recipient)) return void res.status(400).json({ error: OWN_VAULT });
    const demoId = req.body.demoId === true;
    const recipient = await resolveQr(parsed.recipient, parsed.pair);
    if (typeof recipient === 'string') return void res.status(400).json({ error: recipient });
    const refused = await idProblem(parsed.owner, recipient, parsed.pair, demoId);
    if (refused) return void res.status(refused.status).json({ error: refused.error, code: refused.code });
    const open = (await listSnipes()).filter((s) => s.owner === parsed.owner && (s.status === 'WATCHING' || s.status === 'AWAITING_DEPOSIT'));
    if (open.length >= MAX_OPEN) return void res.status(409).json({ error: 'You have 50 snipes open. Cancel one before adding another.' });
    // best effort: a missing reference rate only means no savings line later
    const now = await getRate(parsed.pair).catch(() => null);
    const id = randomUUID();
    // only goes live once the owner's own deposit has landed; an alert has nothing to fund
    const deposit = parsed.kind === 'alert' ? undefined : await planDeposit(id, parsed.amount * (parsed.plan?.months ?? 1));
    const snipe = await insertSnipe({
      ...parsed,
      recipient,
      demoId: parsed.kind === 'alert' ? undefined : demoId,
      plan: parsed.plan && deposit ? { ...parsed.plan, shares: splitShares(deposit.amount, parsed.plan.months) } : undefined,
      id,
      status: deposit ? 'AWAITING_DEPOSIT' : 'WATCHING',
      createdAt: new Date().toISOString(),
      idempotencyKey: randomUUID(),
      createdRate: now && now.source !== 'fallback' ? now.value : undefined,
      deposit,
    });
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
    if (await paysVault(parsed.recipient)) return void res.status(400).json({ error: OWN_VAULT });
    const recipient = has('recipient') ? await resolveQr(parsed.recipient, snipe.pair) : snipe.recipient;
    if (typeof recipient === 'string') return void res.status(400).json({ error: recipient });
    const refused = has('recipient') ? await idProblem(snipe.owner, recipient, snipe.pair, snipe.demoId ?? false) : undefined;
    if (refused) return void res.status(refused.status).json({ error: refused.error, code: refused.code });
    // last, so an approval isn't used up by an edit that was going to be refused anyway
    if (!sameRecipient(recipient, snipe.recipient) && !(await approvedBy(snipe.owner, body.proof))) return void res.status(403).json(NEEDS_APPROVAL);
    const updated = await transitionSnipe(snipe.id, ['AWAITING_DEPOSIT', 'WATCHING'], {
      targetRate: parsed.targetRate,
      recipient,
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
    if (await missingPasskey(snipe.owner)) return void res.status(403).json(PASSKEY_FIRST);
    res.json({ ...(await buildDeposit(snipe)), deposit: snipe.deposit, confirm: await depositChallenge(snipe.owner, snipe.id) });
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
    // a Google or email wallet signs without asking, so its passkey has to say yes as well
    if (!isPasskeyWallet(snipe.owner) && !(await confirmed(snipe.owner, (req.body as Body).confirm, snipe.id))) return void res.status(403).json(PASSKEY_FIRST);
    const deposit = await submitDeposit(
      snipe,
      xdr,
      async (hash) => {
        const used = (await listSnipes()).some((s) => s.id !== snipe.id && (s.deposit?.txHash === hash || s.deposit?.pendingHash === hash));
        if (used || !(await claimDeposit(snipe.id, snipe.deposit!.pendingHash, hash))) throw new NotSent('This snipe is no longer waiting for that deposit');
      },
      async (hash) => void (await releaseDeposit(snipe.id, hash)),
    );
    const live = await transitionSnipe(snipe.id, 'AWAITING_DEPOSIT', { status: 'WATCHING', deposit, error: undefined });
    console.log(`[deposit] ${snipe.id} funded with ${deposit.amount} XLM (${deposit.txHash})`);
    if (snipe.kind === 'plan') await startNextMonth(snipe.id).catch(() => null);
    res.json(live ?? (await getSnipe(snipe.id)));
  } catch (err) {
    if (err instanceof AuthError) return void res.status(403).json({ error: err.message });
    if (err instanceof DepositError || err instanceof NotSent) {
      // two tabs sent the same one and the other got there first: that's a success
      const now = await getSnipe(req.params.id);
      if (now?.deposit?.txHash) return void res.json(now);
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// Demo mode for plans: start the next month now instead of waiting a month.
snipesRouter.post('/:id/next-month', demoOnly, async (req, res, next) => {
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
snipesRouter.post('/:id/simulate', demoOnly, async (req, res, next) => {
  try {
    const snipe = await getSnipe(req.params.id);
    if (!snipe) {
      res.status(404).json({ error: 'Snipe not found' });
      return;
    }
    if (!(await canActFor(req, snipe.owner))) return void res.status(401).json(NEEDS_SIGN_IN);
    const updated = await executeSnipe(snipe.id, { by: 'demo', reason: 'target', rate: snipe.targetRate });
    res.json(updated);
  } catch (err) {
    if (err instanceof SnipeStateError) {
      res.status(409).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// The sender emptied the escrow contract themselves. We look for ourselves rather than take their word.
snipesRouter.post('/:id/taken-back', async (req, res, next) => {
  try {
    const snipe = await getSnipe(req.params.id);
    if (!snipe) return void res.status(404).json({ error: 'Snipe not found' });
    if (!(await canActFor(req, snipe.owner))) return void res.status(401).json(NEEDS_SIGN_IN);
    // a plan's months share one deposit
    const e = snipe.deposit?.escrow;
    if (e) await syncTakenBack((await listSnipes()).filter((s) => s.owner === snipe.owner && s.deposit?.escrow?.id === e.id));
    res.json(await getSnipe(snipe.id));
  } catch (err) {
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
