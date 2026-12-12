import { promises as fs } from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { config } from './config.js';

// With DATABASE_URL set, state lives in Postgres and survives restarts and deploys.
// Without it (local dev) the same calls read and write JSON files.
const pool = config.databaseUrl
  ? new pg.Pool({ connectionString: config.databaseUrl, max: 5, connectionTimeoutMillis: 10_000 })
  : null;

// an idle connection dropped by the database must not take the server down with it
pool?.on('error', (err) => console.warn('[db] idle connection lost:', err.message));

export const usingDb = pool !== null;
export const storageKind = pool ? 'postgres' : 'file';

const ignore = () => undefined;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// The database can restart at any time. Only connecting is retried: once a
// transaction has started, whether it committed is the caller's to find out.
async function connect(): Promise<pg.PoolClient> {
  for (let attempt = 1; ; attempt++) {
    let client: pg.PoolClient | undefined;
    try {
      client = await pool!.connect();
      // without a listener, losing the connection mid-query would crash the process
      client.on('error', ignore);
      await client.query('select 1');
      return client;
    } catch (err) {
      client?.release(true);
      if (attempt >= 5) throw err;
      await sleep(attempt * 500);
    }
  }
}

export async function transaction<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await connect();
  let broken = false;
  try {
    await client.query('begin');
    const out = await fn(client);
    await client.query('commit');
    return out;
  } catch (err) {
    await client.query('rollback').catch(() => {
      broken = true;
    });
    throw err;
  } finally {
    client.off('error', ignore);
    client.release(broken);
  }
}

export async function ensureDb() {
  if (!pool) return;
  await transaction(async (c) => {
    // two instances can start together during a deploy
    await c.query('select pg_advisory_xact_lock(727274)');
    await c.query('create table if not exists snipes (seq bigserial, id text primary key, data jsonb not null)');
    await c.query('create table if not exists docs (name text primary key, data jsonb not null)');
  });
}

// ---- small single-document state (Telegram links, price history) ----

const fileQueues = new Map<string, Promise<unknown>>();

async function readJson<T>(file: string): Promise<T | undefined> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8')) as T;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw err;
  }
}

async function writeJson(file: string, data: unknown) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2));
  await fs.rename(tmp, file);
}

export async function readDoc<T>(name: string, file: string): Promise<T | undefined> {
  if (!pool) return readJson<T>(file);
  return transaction(async (c) => (await c.query('select data from docs where name = $1', [name])).rows[0]?.data as T | undefined);
}

// Read, change and save as one step, so two writers can't drop each other's changes.
export async function updateDoc<T, R>(name: string, file: string, initial: T, change: (doc: T) => R): Promise<R> {
  if (pool) {
    return transaction(async (c) => {
      await c.query('insert into docs (name, data) values ($1, $2) on conflict do nothing', [name, JSON.stringify(initial)]);
      const doc = (await c.query('select data from docs where name = $1 for update', [name])).rows[0].data as T;
      const out = change(doc);
      await c.query('update docs set data = $2 where name = $1', [name, JSON.stringify(doc)]);
      return out;
    });
  }
  const run = (fileQueues.get(file) ?? Promise.resolve()).then(async () => {
    const doc = (await readJson<T>(file)) ?? structuredClone(initial);
    const out = change(doc);
    await writeJson(file, doc);
    return out;
  });
  fileQueues.set(file, run.catch(() => undefined));
  return run;
}
