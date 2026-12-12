import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { StrKey } from '@stellar/stellar-sdk';
import { canActFor, NEEDS_SIGN_IN } from '../services/auth.js';
import { getRate } from '../services/reflector.js';
import { buildDepositXdr, DepositError, planDeposit, submitDeposit } from '../services/deposit.js';
import { executeSnipe, refundSnipe, SnipeStateError } from '../services/executor.js';
import { getSnipe, insertSnipe, listSnipes, transitionSnipe, updateSnipe } from '../store.js';
import { PAIRS, type Pair, type Recipient, type Snipe } from '../types.js';

export const snipesRouter = Router();

const MAX_AMOUNT = 10_000;
const MAX_SEND_BY_DAYS = 90;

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
  if (owner !== 'guest' && !StrKey.isValidEd25519PublicKey(owner)) return 'owner must be a Stellar address or "guest"';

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

  const targetRate = Number(body.targetRate);
  if (!Number.isFinite(targetRate) || targetRate <= 0) return 'targetRate must be a positive number';

  const recipient = parseRecipient(body.recipient);
  if (typeof recipient === 'string') return recipient;

  let sendBy: string | undefined;
  if (body.sendBy != null && body.sendBy !== '') {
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
    kind: 'send',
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
    const id = randomUUID();
    // best effort: a missing reference rate only means no savings line later
    const now = await getRate(parsed.pair).catch(() => null);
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
      deposit: funded ? await planDeposit(id, parsed.amount) : undefined,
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
    res.json({ xdr: await buildDepositXdr(snipe), deposit: snipe.deposit });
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
      await updateSnipe(snipe.id, { deposit: { ...snipe.deposit!, pendingHash: hash } });
    });
    const live = await transitionSnipe(snipe.id, 'AWAITING_DEPOSIT', { status: 'WATCHING', deposit, error: undefined });
    console.log(`[deposit] ${snipe.id} funded with ${deposit.amount} XLM (${deposit.txHash})`);
    res.json(live ?? (await getSnipe(snipe.id)));
  } catch (err) {
    if (err instanceof DepositError) {
      res.status(400).json({ error: err.message });
      return;
    }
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

// A watching snipe that was funded gets its deposit sent back.
snipesRouter.post('/:id/cancel', async (req, res, next) => {
  try {
    const target = await getSnipe(req.params.id);
    if (!target) return void res.status(404).json({ error: 'Snipe not found' });
    if (!(await canActFor(req, target.owner))) return void res.status(401).json(NEEDS_SIGN_IN);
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
