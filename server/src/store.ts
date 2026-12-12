import { promises as fs } from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import type { Snipe } from './types.js';

const file = config.snipesFile;

// The worker and the API both write to the same file, so every write goes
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
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
}

async function save(snipes: Snipe[]): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(snipes, null, 2));
  await fs.rename(tmp, file);
}

export async function ensureStore(): Promise<void> {
  await serialize(async () => {
    try {
      await fs.access(file);
    } catch {
      await save([]);
    }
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
  return serialize(load);
}

export async function getSnipe(id: string): Promise<Snipe | undefined> {
  const all = await listSnipes();
  return all.find((s) => s.id === id);
}

export function insertSnipe(snipe: Snipe): Promise<Snipe> {
  return serialize(async () => {
    const all = await load();
    all.push(snipe);
    await save(all);
    return snipe;
  });
}

export function updateSnipe(
  id: string,
  patch: Partial<Omit<Snipe, 'id'>>,
): Promise<Snipe | undefined> {
  return serialize(async () => {
    const all = await load();
    const idx = all.findIndex((s) => s.id === id);
    if (idx === -1) return undefined;
    const prev = all[idx];
    all[idx] = { ...prev, ...patch };
    await save(all);
    emit(prev, all[idx]);
    return all[idx];
  });
}

// Compare-and-set on status. Returns undefined if the snipe isn't in `from`,
// which is how the worker and the demo button avoid executing the same snipe twice.
export function transitionSnipe(
  id: string,
  from: Snipe['status'] | Snipe['status'][],
  patch: Partial<Omit<Snipe, 'id'>>,
): Promise<Snipe | undefined> {
  const allowed = Array.isArray(from) ? from : [from];
  return serialize(async () => {
    const all = await load();
    const idx = all.findIndex((s) => s.id === id);
    if (idx === -1 || !allowed.includes(all[idx].status)) return undefined;
    const prev = all[idx];
    all[idx] = { ...prev, ...patch };
    await save(all);
    emit(prev, all[idx]);
    return all[idx];
  });
}

// Starts a plan's next month in one write: the child snipe is added and the
// plan's month counter moves on together, or neither happens. A second caller
// that read the same counter (worker vs. the demo button) gets undefined.
export function claimPlanMonth(planId: string, expectedCycle: number, child: Snipe, planPatch: Partial<Omit<Snipe, 'id'>>) {
  return serialize(async () => {
    const all = await load();
    const idx = all.findIndex((s) => s.id === planId);
    const plan = all[idx];
    if (!plan || plan.status !== 'WATCHING' || plan.plan?.cycle !== expectedCycle) return undefined;
    if (all.some((s) => s.id === child.id)) return undefined;
    all[idx] = { ...plan, ...planPatch };
    all.push(child);
    await save(all);
    emit(plan, all[idx]);
    return child;
  });
}
