import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { StrKey } from '@stellar/stellar-sdk';
import { executeSnipe, SnipeStateError } from '../services/executor.js';
import { getSnipe, insertSnipe, listSnipes, transitionSnipe } from '../store.js';
import { PAIRS, type Pair, type Recipient, type Snipe } from '../types.js';

export const snipesRouter = Router();

const MAX_AMOUNT = 10_000;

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

  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0) return 'amount must be a positive number';
  if (amount > MAX_AMOUNT) return `amount can't exceed ${MAX_AMOUNT} USDC`;

  const targetRate = Number(body.targetRate);
  if (!Number.isFinite(targetRate) || targetRate <= 0) return 'targetRate must be a positive number';

  const recipient = parseRecipient(body.recipient);
  if (typeof recipient === 'string') return recipient;

  return {
    owner,
    pair,
    amount: Math.round(amount * 100) / 100,
    targetRate,
    recipient,
  };
}

snipesRouter.get('/', async (req, res, next) => {
  try {
    const owner = str(req.query.owner, 56);
    const all = await listSnipes();
    const rows = owner ? all.filter((s) => s.owner === owner) : all;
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
    const snipe = await insertSnipe({
      ...parsed,
      id: randomUUID(),
      status: 'WATCHING',
      createdAt: new Date().toISOString(),
      idempotencyKey: randomUUID(),
    });
    res.status(201).json(snipe);
  } catch (err) {
    next(err);
  }
});

// Demo mode: act as if the oracle just printed the target rate, then run the
// exact same execution path the worker uses.
snipesRouter.post('/:id/simulate', async (req, res, next) => {
  try {
    const all = await listSnipes();
    const snipe = all.find((s) => s.id === req.params.id);
    if (!snipe) {
      res.status(404).json({ error: 'Snipe not found' });
      return;
    }
    const updated = await executeSnipe(snipe.id, { by: 'demo', rate: snipe.targetRate });
    res.json(updated);
  } catch (err) {
    if (err instanceof SnipeStateError) {
      res.status(409).json({ error: err.message });
      return;
    }
    next(err);
  }
});

snipesRouter.post('/:id/cancel', async (req, res, next) => {
  try {
    const cancelled = await transitionSnipe(req.params.id, 'WATCHING', {
      status: 'CANCELLED',
      cancelledAt: new Date().toISOString(),
    });
    if (cancelled) {
      res.json(cancelled);
      return;
    }
    const snipe = await getSnipe(req.params.id);
    if (!snipe) res.status(404).json({ error: 'Snipe not found' });
    else res.status(409).json({ error: `Snipe is ${snipe.status.toLowerCase()}, only watching snipes can be cancelled` });
  } catch (err) {
    next(err);
  }
});
