import { config } from '../config.js';
import { readDoc, updateDoc } from '../db.js';
import { PAIRS, type Pair } from '../types.js';
import { onFreshRate, readPriceAt, readRecentPrices, ROUND_SEC, type PricePoint } from './reflector.js';

const KEEP_SEC = 7 * 24 * 3600;
const BACKFILL_STEP_SEC = 1800;
const BACKFILL_SPAN_SEC = 24 * 3600;

type Series = Map<number, number>; // round timestamp -> value
const series = new Map<Pair, Series>(PAIRS.map((p) => [p, new Map()]));

const file = config.reflector.historyFile;
let saveTimer: NodeJS.Timeout | null = null;

// true if any of the points is a round we didn't have yet
function add(pair: Pair, points: PricePoint[]): boolean {
  const s = series.get(pair)!;
  let fresh = false;
  const cutoff = Math.floor(Date.now() / 1000) - KEEP_SEC;
  for (const p of points) {
    if (p.t < cutoff || !(p.v > 0)) continue;
    fresh ||= !s.has(p.t);
    s.set(p.t, p.v);
  }
  for (const t of s.keys()) if (t < cutoff) s.delete(t);
  return fresh;
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(async () => {
    saveTimer = null;
    try {
      await updateDoc<Record<string, [number, number][]>, void>('history', file, {}, (doc) => {
        for (const [pair, s] of series) doc[pair] = [...s].sort((a, b) => a[0] - b[0]);
      });
    } catch (err) {
      console.warn('[history] could not save:', (err as Error).message);
    }
  }, 2000);
}

async function load() {
  try {
    const raw = await readDoc<Record<string, [number, number][]>>('history', file);
    for (const pair of PAIRS) add(pair, (raw?.[pair] ?? []).map(([t, v]) => ({ t, v })));
  } catch (err) {
    console.warn('[history] could not load:', (err as Error).message);
  }
}

// the first caller loads it; by then the store is ready
let loading: Promise<void> | null = null;
const ready = () => (loading ??= load());

// every fresh oracle read becomes a point; repeated reads of one round just overwrite it
onFreshRate((rate) => {
  if (!rate.oracleTime) return;
  const point = { t: Math.floor(Date.parse(rate.oracleTime) / 1000), v: rate.value };
  // load first, or an early save would overwrite the stored week with one point
  void ready().then(() => {
    if (add(rate.pair, [point])) scheduleSave();
  });
});

async function backfillPair(pair: Pair) {
  const s = series.get(pair)!;
  add(pair, await readRecentPrices(pair));

  const now = Math.floor(Date.now() / 1000 / ROUND_SEC) * ROUND_SEC;
  const have = (t: number) => {
    for (let d = -BACKFILL_STEP_SEC / 2; d < BACKFILL_STEP_SEC / 2; d += ROUND_SEC) if (s.has(t + d)) return true;
    return false;
  };
  const missing: number[] = [];
  for (let t = now - BACKFILL_SPAN_SEC; t < now; t += BACKFILL_STEP_SEC) if (!have(t)) missing.push(t);

  // newest first, and stop at the first gap: that's where Reflector's retention ends
  for (const t of missing.reverse()) {
    // a free RPC turns us away if we hurry, and live prices need it more than the chart does
    await new Promise((r) => setTimeout(r, 400));
    const p = await readPriceAt(pair, t);
    if (!p) break;
    add(pair, [p]);
  }
}

// Reflector keeps about a day of rounds. Pull what we don't have so the chart
// isn't empty after a fresh deploy. Runs in the background, a pair at a time.
export async function backfillHistory() {
  await ready();
  for (const pair of PAIRS) {
    try {
      const before = series.get(pair)!.size;
      await backfillPair(pair);
      const added = series.get(pair)!.size - before;
      if (added) console.log(`[history] ${pair}: backfilled ${added} points`);
    } catch (err) {
      console.warn(`[history] ${pair} backfill failed:`, (err as Error).message);
    }
  }
  scheduleSave();
}

export const RANGES = { '24h': 24 * 3600, '7d': KEEP_SEC } as const;
export type Range = keyof typeof RANGES;

// at most ~maxPoints, keeping each bucket's last value so the line ends on the real latest price
export async function getHistory(pair: Pair, range: Range, maxPoints = 240): Promise<PricePoint[]> {
  await ready();
  const from = Math.floor(Date.now() / 1000) - RANGES[range];
  const points = [...series.get(pair)!]
    .filter(([t]) => t >= from)
    .sort((a, b) => a[0] - b[0])
    .map(([t, v]) => ({ t, v }));
  if (points.length <= maxPoints) return points;

  const bucket = RANGES[range] / maxPoints;
  const out: PricePoint[] = [];
  for (const p of points) {
    const last = out.at(-1);
    if (last && Math.floor((last.t - from) / bucket) === Math.floor((p.t - from) / bucket)) out[out.length - 1] = p;
    else out.push(p);
  }
  return out;
}
