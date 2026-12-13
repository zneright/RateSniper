import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  Account,
  Contract,
  Keypair,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';
import { config } from '../config.js';
import { PAIR_INFO, PAIRS, type Pair, type Rate, type RatesSnapshot } from '../types.js';

interface Feed {
  pair: Pair;
  symbol: string;
  network: 'testnet' | 'mainnet';
  contractId: string;
  rpcUrl: string;
  // Reflector quotes everything in USD per unit of the asset. For USD/BRL we
  // want BRL per USD, so those feeds get inverted.
  invert: boolean;
}

const { reflector } = config;

// Last resort if the RPC is down and nothing was ever cached. Rough Dec 2026 levels, and
// the worker never fires on them.
const FALLBACK: Record<Pair, number> = {
  'USD/PHP': 64.07,
  'USD/BRL': 5.745,
  'USD/ARS': 1631.5,
  'USD/PEN': 3.475,
  'USD/COP': 3507.8,
  'USD/TRY': 51.21,
  'USD/MXN': 19.88,
  'USD/INR': 92.43,
  'USD/NGN': 1371.6,
  'USD/KES': 130.4,
  'XLM/USD': 0.122,
};

const FEEDS: Feed[] = PAIRS.map((pair) =>
  pair === 'XLM/USD'
    ? { pair, symbol: 'XLM', network: 'testnet', contractId: reflector.contractId, rpcUrl: reflector.rpcUrl, invert: false }
    : { pair, symbol: PAIR_INFO[pair].quote, network: 'mainnet', contractId: reflector.fxContractId, rpcUrl: reflector.fxRpcUrl, invert: true },
);

const PASSPHRASE = { testnet: Networks.TESTNET, mainnet: Networks.PUBLIC } as const;

const servers = new Map<string, rpc.Server>();
const decimalsCache = new Map<string, number>();

// Simulation needs a source account but never checks it exists on-chain.
const simSource = Keypair.random().publicKey();

function server(url: string) {
  let s = servers.get(url);
  if (!s) {
    s = new rpc.Server(url, { allowHttp: url.startsWith('http://') });
    servers.set(url, s);
  }
  return s;
}

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

async function simulate(feed: Feed, method: string, ...args: xdr.ScVal[]): Promise<unknown> {
  try {
    return await simulateOn(feed.rpcUrl, feed, method, args);
  } catch (err) {
    if (feed.network !== 'mainnet' || !reflector.fxRpcBackupUrl) throw err;
    return simulateOn(reflector.fxRpcBackupUrl, feed, method, args);
  }
}

async function simulateOn(rpcUrl: string, feed: Feed, method: string, args: xdr.ScVal[]): Promise<unknown> {
  const tx = new TransactionBuilder(new Account(simSource, '0'), {
    fee: '100',
    networkPassphrase: PASSPHRASE[feed.network],
  })
    .addOperation(new Contract(feed.contractId).call(method, ...args))
    .setTimeout(30)
    .build();

  const sim = await withTimeout(
    server(rpcUrl).simulateTransaction(tx),
    reflector.timeoutMs,
    `${feed.network} ${method}`,
  );
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${method} failed: ${sim.error}`);
  if (!sim.result) throw new Error(`${method} returned nothing`);
  return scValToNative(sim.result.retval);
}

// Reflector's Asset enum: Stellar(Address) | Other(Symbol)
const otherAsset = (symbol: string) =>
  xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Other'), xdr.ScVal.scvSymbol(symbol)]);

async function decimals(feed: Feed): Promise<number> {
  const cached = decimalsCache.get(feed.contractId);
  if (cached !== undefined) return cached;
  const d = Number(await simulate(feed, 'decimals'));
  decimalsCache.set(feed.contractId, d);
  return d;
}

type PriceData = { price: bigint; timestamp: bigint };

// i128 with `dec` decimals. Split integer/fraction so we don't lose precision
// converting a 10^14-scaled bigint straight to a float.
function toValue(feed: Feed, dec: number, price: bigint): number {
  const scale = 10n ** BigInt(dec);
  const raw = Number(price / scale) + Number(price % scale) / Number(scale);
  if (!(raw > 0)) throw new Error(`bad price for ${feed.symbol}: ${price}`);
  return feed.invert ? 1 / raw : raw;
}

export const ROUND_SEC = 300; // Reflector publishes every 5 minutes

// still the oracle's newest price: the round after it isn't due yet
function isCurrent(rate: Rate | undefined): rate is Rate {
  const age = rate?.source === 'reflector' && rate.oracleTime ? Date.now() - Date.parse(rate.oracleTime) : -1;
  return age >= 0 && age < ROUND_SEC * 1000;
}

async function readFeed(feed: Feed): Promise<Rate> {
  const held = lastGood.get(feed.pair);
  if (isCurrent(held) && held.contractId === feed.contractId) return { ...held, fetchedAt: new Date().toISOString() };
  const [dec, data] = await Promise.all([decimals(feed), simulate(feed, 'lastprice', otherAsset(feed.symbol))]);

  // lastprice returns Option<PriceData>; None comes back as undefined/null
  if (!data) throw new Error(`no price for ${feed.symbol}`);
  const { price, timestamp } = data as PriceData;

  return {
    pair: feed.pair,
    value: toValue(feed, dec, price),
    source: 'reflector',
    network: feed.network,
    contractId: feed.contractId,
    oracleTime: new Date(Number(timestamp) * 1000).toISOString(),
    fetchedAt: new Date().toISOString(),
  };
}

// ---- cache ----

const lastGood = new Map<Pair, Rate>();
let snapshot: RatesSnapshot | null = null;
let snapshotAt = 0;
let inflight: Promise<RatesSnapshot> | null = null;

async function loadDiskCache() {
  try {
    const raw = JSON.parse(await fs.readFile(reflector.cacheFile, 'utf8')) as Rate[];
    for (const r of raw) if (r && r.pair && r.value > 0) lastGood.set(r.pair, r);
  } catch {
    // no cache yet
  }
}

async function saveDiskCache() {
  try {
    await fs.mkdir(path.dirname(reflector.cacheFile), { recursive: true });
    await fs.writeFile(reflector.cacheFile, JSON.stringify([...lastGood.values()], null, 2));
  } catch (err) {
    console.warn('[reflector] could not write rate cache:', (err as Error).message);
  }
}

const diskReady = loadDiskCache();

const freshListeners = new Set<(rate: Rate) => void>();
export const onFreshRate = (fn: (rate: Rate) => void) => freshListeners.add(fn);

async function refresh(): Promise<RatesSnapshot> {
  await diskReady;
  const results = await Promise.allSettled(FEEDS.map(readFeed));
  let fresh = 0;

  const rates = results.map((res, i): Rate => {
    const feed = FEEDS[i];
    if (res.status === 'fulfilled') {
      fresh++;
      lastGood.set(feed.pair, res.value);
      for (const fn of freshListeners) fn(res.value);
      return res.value;
    }

    console.warn(`[reflector] ${feed.pair}: ${(res.reason as Error)?.message ?? res.reason}`);
    const cached = lastGood.get(feed.pair);
    if (cached) return { ...cached, source: 'cache' };

    return {
      pair: feed.pair,
      value: FALLBACK[feed.pair],
      source: 'fallback',
      network: feed.network,
      contractId: feed.contractId,
      oracleTime: null,
      fetchedAt: new Date().toISOString(),
    };
  });

  if (fresh > 0) await saveDiskCache();

  return {
    rates,
    updatedAt: new Date().toISOString(),
    stale: fresh < FEEDS.length,
  };
}

export async function getRates(opts: { force?: boolean } = {}): Promise<RatesSnapshot> {
  const age = Date.now() - snapshotAt;
  if (!opts.force && snapshot && age < reflector.cacheTtlMs) return snapshot;

  // collapse concurrent callers (API + worker) into one round of RPC calls
  if (!inflight) {
    inflight = refresh()
      .then((s) => {
        snapshot = s;
        snapshotAt = Date.now();
        return s;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

export async function getRate(pair: Pair, opts?: { force?: boolean }): Promise<Rate> {
  const snap = await getRates(opts);
  const rate = snap.rates.find((r) => r.pair === pair);
  if (!rate) throw new Error(`unsupported pair ${pair}`);
  return rate;
}

export interface PricePoint {
  t: number; // unix seconds, as Reflector stamps it
  v: number;
}

const feedFor = (pair: Pair) => {
  const feed = FEEDS.find((f) => f.pair === pair);
  if (!feed) throw new Error(`unsupported pair ${pair}`);
  return feed;
};

// The last ~20 rounds (Reflector caps `prices` there), newest first.
export async function readRecentPrices(pair: Pair): Promise<PricePoint[]> {
  const feed = feedFor(pair);
  const [dec, data] = await Promise.all([
    decimals(feed),
    simulate(feed, 'prices', otherAsset(feed.symbol), nativeToScVal(20, { type: 'u32' })),
  ]);
  return ((data as PriceData[] | null) ?? []).map((d) => ({ t: Number(d.timestamp), v: toValue(feed, dec, d.price) }));
}

// The round at a given time, or null once it's past Reflector's retention window.
export async function readPriceAt(pair: Pair, t: number): Promise<PricePoint | null> {
  const feed = feedFor(pair);
  const [dec, data] = await Promise.all([
    decimals(feed),
    simulate(feed, 'price', otherAsset(feed.symbol), nativeToScVal(BigInt(t), { type: 'u64' })),
  ]);
  if (!data) return null;
  const d = data as PriceData;
  return { t: Number(d.timestamp), v: toValue(feed, dec, d.price) };
}

export const reflectorFeeds = FEEDS.map(({ pair, network, contractId }) => ({ pair, network, contractId }));
