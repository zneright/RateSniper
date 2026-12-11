import { promises as fs } from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { PAIRS, type Pair } from '../types.js';
import { onFreshRate, readPriceAt, readRecentPrices, type PricePoint } from './reflector.js';

const KEEP_SEC = 7 * 24 * 3600;
const ROUND_SEC = 300; // Reflector publishes every 5 minutes
const BACKFILL_STEP_SEC = 1800;
const BACKFILL_SPAN_SEC = 24 * 3600;

type Series = Map<number, number>; // round timestamp -> value
const series = new Map<Pair, Series>(PAIRS.map((p) => [p, new Map()]));

const file = config.reflector.historyFile;
let saveTimer: NodeJS.Timeout | null = null;

function add(pair: Pair, points: PricePoint[]) {
  const s = series.get(pair)!;
  const cutoff = Math.floor(Date.now() / 1000) - KEEP_SEC;
  for (const p of points) if (p.t >= cutoff && p.v > 0) s.set(p.t, p.v);
  for (const t of s.keys()) if (t < cutoff) s.delete(t);
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(async () => {
    saveTimer = null;
    const out: Record<string, [number, number][]> = {};
    for (const [pair, s] of series) out[pair] = [...s].sort((a, b) => a[0] - b[0]);
    try {
      await fs.mkdir(path.dirname(file), { recursive: true });
      const tmp = `${file}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(out));
      await fs.rename(tmp, file);
    } catch (err) {
      console.warn('[history] could not save:', (err as Error).message);
    }
  }, 2000);
}

async function load() {
  try {
    const raw = JSON.parse(await fs.readFile(file, 'utf8')) as Record<string, [number, number][]>;
    for (const pair of PAIRS) add(pair, (raw[pair] ?? []).map(([t, v]) => ({ t, v })));
  } catch {
    // first run
  }
}

const ready = load();

// every fresh oracle read becomes a point; repeated reads of one round just overwrite it
onFreshRate((rate) => {
  if (!rate.oracleTime) return;
  add(rate.pair, [{ t: Math.floor(Date.parse(rate.oracleTime) / 1000), v: rate.value }]);
  scheduleSave();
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
    const p = await readPriceAt(pair, t);
    if (!p) break;
    add(pair, [p]);
  }
}

// Reflector keeps about a day of rounds. Pull what we don't have so the chart
// isn't empty after a fresh deploy. Runs in the background, a pair at a time.
export async function backfillHistory() {
  await ready;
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
  await ready;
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
