import { promises as fs } from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { ensureDb, readDoc, transaction, updateDoc, usingDb } from './db.js';
import { fromStored, needsSealing, seal, sealing, toStored, unseal } from './seal.js';
import type { EscrowRef, LocalPayout, PayoutReceipt, Snipe } from './types.js';

const file = config.snipesFile;

// File mode (local dev): the worker and the API both write to the same file, so every write goes
// through this chain to avoid two read-modify-write cycles interleaving.
let queue: Promise<unknown> = Promise.resolve();

function serialize<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

async function load(): Promise<Snipe[]> {
  try {
    const raw = await fs.readFile(file, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(fromStored) : [];
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
}

async function save(snipes: Snipe[]): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(snipes.map(toStored), null, 2));
  await fs.rename(tmp, file);
}

export async function ensureStore(): Promise<void> {
  if (usingDb) await ensureDb();
  await checkDataKey();
  if (usingDb) return;
  await serialize(async () => {
    try {
      await fs.access(file);
    } catch {
      await save([]);
    }
  });
}

// Starting with a missing or different key would make stored recipients unreadable halfway
// through a payout, so the server refuses to start instead.
async function checkDataKey() {
  const saved = await readDoc<{ check?: string }>('datakey', config.dataKeyFile);
  if (saved?.check) {
    try {
      unseal(saved.check, 'datakey');
    } catch {
      throw new Error("DATA_KEY isn't the one this data was stored with. Put the old value back.");
    }
  } else if (sealing) {
    await updateDoc<{ check?: string }, void>('datakey', config.dataKeyFile, {}, (d) => {
      d.check = seal('ok', 'datakey');
    });
  }
}

// Encrypts what was stored before the key was set.
export async function sealStored(): Promise<void> {
  if (!sealing) return;
  if (!usingDb) return serialize(async () => save(await load()));
  await transaction(async (c) => {
    const rows = (await c.query('select data from snipes for update')).rows.map((r) => r.data as Snipe).filter(needsSealing);
    for (const s of rows) await c.query('update snipes set data = $2 where id = $1', [s.id, JSON.stringify(toStored(s))]);
    if (rows.length) console.log(`[store] encrypted ${rows.length} recipients`);
  });
}

type ChangeListener = (prev: Snipe, next: Snipe) => void;
const listeners: ChangeListener[] = [];

// Called after every saved update, so side effects like alerts see each change exactly once.
export function onSnipeChange(fn: ChangeListener) {
  listeners.push(fn);
}

function emit(prev: Snipe, next: Snipe) {
  for (const fn of listeners) {
    try {
      fn(prev, next);
    } catch (err) {
      console.warn('[store] change listener failed:', (err as Error).message);
    }
  }
}

export function listSnipes(): Promise<Snipe[]> {
  if (!usingDb) return serialize(load);
  return transaction(async (c) => (await c.query('select data from snipes order by seq')).rows.map((r) => fromStored(r.data as Snipe)));
}

export async function getSnipe(id: string): Promise<Snipe | undefined> {
  if (!usingDb) return (await listSnipes()).find((s) => s.id === id);
  return transaction(async (c) => read((await c.query('select data from snipes where id = $1', [id])).rows[0]));
}

const read = (row: { data: Snipe } | undefined) => (row ? fromStored(row.data) : undefined);

export function insertSnipe(snipe: Snipe): Promise<Snipe> {
  if (usingDb) {
    return transaction(async (c) => {
      await c.query('insert into snipes (id, data) values ($1, $2)', [snipe.id, JSON.stringify(toStored(snipe))]);
      return snipe;
    });
  }
  return serialize(async () => {
    const all = await load();
    all.push(snipe);
    await save(all);
    return snipe;
  });
}

type Patch = Partial<Omit<Snipe, 'id'>>;
// a function gets the row as it is under the lock, for anything worked out from the snipe itself
type Change = Patch | ((now: Snipe) => Patch);
const apply = (prev: Snipe, c: Change): Snipe => ({ ...prev, ...(typeof c === 'function' ? c(prev) : c) });

// One snipe, changed only if `allowed` says so. In Postgres the row is locked while
// we look, so this holds even with two servers running during a deploy.
async function change(id: string, allowed: (s: Snipe) => boolean, patch: Change): Promise<Snipe | undefined> {
  const done = usingDb
    ? await transaction(async (c) => {
        const prev = read((await c.query('select data from snipes where id = $1 for update', [id])).rows[0]);
        if (!prev || !allowed(prev)) return undefined;
        const next = apply(prev, patch);
        await c.query('update snipes set data = $2 where id = $1', [id, JSON.stringify(toStored(next))]);
        return { prev, next };
      })
    : await serialize(async () => {
        const all = await load();
        const idx = all.findIndex((s) => s.id === id);
        if (idx === -1 || !allowed(all[idx])) return undefined;
        const prev = all[idx];
        const next = (all[idx] = apply(prev, patch));
        await save(all);
        return { prev, next };
      });
  if (!done) return undefined;
  emit(done.prev, done.next);
  return done.next;
}

export function updateSnipe(id: string, patch: Patch): Promise<Snipe | undefined> {
  return change(id, () => true, patch);
}

// Saves the hash of a deposit about to be sent. Refused if the snipe was cancelled or funded
// meanwhile, or another tab got in first, so one snipe never takes two deposits.
export function claimDeposit(id: string, previous: string | undefined, hash: string): Promise<Snipe | undefined> {
  const free = (s: Snipe) =>
    s.status === 'AWAITING_DEPOSIT' && Boolean(s.deposit) && !s.deposit!.txHash && (s.deposit!.pendingHash === previous || s.deposit!.pendingHash === hash);
  return change(id, free, (s) => ({ deposit: { ...s.deposit!, pendingHash: hash, pendingAt: new Date().toISOString() } }));
}

// The network turned it down for good, so the owner can sign another right away.
export function releaseDeposit(id: string, hash: string): Promise<Snipe | undefined> {
  return change(
    id,
    (s) => s.status === 'AWAITING_DEPOSIT' && s.deposit?.pendingHash === hash,
    (s) => ({ deposit: { ...s.deposit!, pendingHash: undefined, pendingAt: undefined } }),
  );
}

// Saves the hash of a refund's second transfer, unless another server got there first.
export function claimForward(id: string, previous: string | undefined, hash: string): Promise<Snipe | undefined> {
  return change(id, (s) => s.refund?.status === 'PENDING' && s.forwardTxHash === previous, { forwardTxHash: hash, forwardAt: new Date().toISOString() });
}

const withEscrow = (s: Snipe, patch: Partial<EscrowRef>): Patch => ({ deposit: { ...s.deposit!, escrow: { ...s.deposit!.escrow!, ...patch } } });

// Saves a move out of the escrow contract before it's sent, unless another server got there first.
export function claimEscrowMove(id: string, previous: string | undefined, sent: NonNullable<EscrowRef['sent']>): Promise<Snipe | undefined> {
  const free = (s: Snipe) => Boolean(s.deposit?.escrow) && !s.deposit!.escrow!.released && !s.refund && s.deposit!.escrow!.sent?.hash === previous;
  return change(id, free, (s) => withEscrow(s, { sent }));
}

export function markReleased(id: string, hash: string): Promise<Snipe | undefined> {
  return change(id, (s) => Boolean(s.deposit?.escrow), (s) => withEscrow(s, { released: hash }));
}

const STROOPS = 10_000_000;
const ownShare = (s: Snipe) => (s.kind === 'plan' && s.plan?.shares ? s.plan.shares.slice(s.plan.cycle) : [s.deposit!.amount]).reduce((sum, x) => sum + BigInt(Math.round(Number(x) * STROOPS)), 0n);

// `left` is what the contract still holds for this sender. Less than this snipe's own share, with
// no move of ours under way, means they took it out themselves. Checked on the locked row.
export function markTakenBack(id: string, left: bigint, unsent = true): Promise<Snipe | undefined> {
  const gone = (s: Snipe) =>
    Boolean(s.deposit?.escrow && s.deposit.txHash && !s.deposit.escrow.released && !s.refund) && (!unsent || !s.deposit!.escrow!.sent) && ownShare(s) > 0n && left < ownShare(s);
  return change(id, gone, (s) => {
    const share = ownShare(s);
    const amount = `${share / 10_000_000n}.${(share % 10_000_000n).toString().padStart(7, '0')}`;
    const refund: PayoutReceipt = {
      provider: 'stellar-testnet',
      status: 'SUCCESS',
      idempotencyKey: s.idempotencyKey,
      reference: 'taken-back',
      asset: 'XLM',
      amount,
      destination: s.owner,
      note: 'You took this deposit back yourself',
    };
    return {
      status: s.status === 'FAILED' ? 'FAILED' : 'CANCELLED',
      cancelledAt: s.cancelledAt ?? new Date().toISOString(),
      refundXlm: s.kind === 'plan' ? amount : undefined,
      pendingTxHash: undefined,
      error: s.status === 'FAILED' ? s.error : undefined,
      refund,
    };
  });
}

// Moves the local payout along, unless it's finished or another server already sent a different
// payment. Whoever saves a hash first is the only one who may send.
export function updateLocal(id: string, previous: string | undefined, local: LocalPayout, more: Patch = {}): Promise<Snipe | undefined> {
  const open = (s: Snipe) => s.status === 'EXECUTED' && s.local?.txHash === previous && s.local?.status !== 'COMPLETED' && s.local?.status !== 'FAILED';
  return change(id, open, { ...more, local });
}

// Compare-and-set on status. Returns undefined if the snipe isn't in `from`,
// which is how the worker and the demo button avoid executing the same snipe twice.
export function transitionSnipe(id: string, from: Snipe['status'] | Snipe['status'][], patch: Change): Promise<Snipe | undefined> {
  const allowed = Array.isArray(from) ? from : [from];
  return change(id, (s) => allowed.includes(s.status), patch);
}

// Starts a plan's next month in one write: the child snipe is added and the
// plan's month counter moves on together, or neither happens. A second caller
// that read the same counter (worker vs. the demo button) gets undefined.
export async function claimPlanMonth(planId: string, expectedCycle: number, child: Snipe, planPatch: Patch): Promise<Snipe | undefined> {
  const ready = (p: Snipe | undefined): p is Snipe => p?.status === 'WATCHING' && p.plan?.cycle === expectedCycle;
  const done = usingDb
    ? await transaction(async (c) => {
        const prev = read((await c.query('select data from snipes where id = $1 for update', [planId])).rows[0]);
        if (!ready(prev)) return undefined;
        const next = { ...prev, ...planPatch };
        await c.query('insert into snipes (id, data) values ($1, $2)', [child.id, JSON.stringify(toStored(child))]);
        await c.query('update snipes set data = $2 where id = $1', [planId, JSON.stringify(toStored(next))]);
        return { prev, next };
      })
    : await serialize(async () => {
        const all = await load();
        const idx = all.findIndex((s) => s.id === planId);
        const prev = all[idx];
        if (!ready(prev) || all.some((s) => s.id === child.id)) return undefined;
        const next = (all[idx] = { ...prev, ...planPatch });
        all.push(child);
        await save(all);
        return { prev, next };
      });
  if (!done) return undefined;
  emit(done.prev, done.next);
  return child;
}
