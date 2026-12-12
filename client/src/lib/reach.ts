import type { Pair, PricePoint } from './types';
import { formatRate } from './format';

export interface Reach {
  hits: number; // separate times the rate climbed to the target
  lastAt?: number; // unix seconds of the latest point at or above it
  high: number;
  atNow: boolean;
  hours: number; // how much history we actually have
}

// Snipes fire when the rate is at or above the target, so count each climb to it once.
export function reachOf(points: PricePoint[], target: number): Reach | null {
  if (points.length < 2 || !Number.isFinite(target) || target <= 0) return null;
  let hits = 0;
  let above = false;
  let lastAt: number | undefined;
  let high = -Infinity;
  for (const p of points) {
    high = Math.max(high, p.v);
    const now = p.v >= target;
    if (now && !above) hits++;
    if (now) lastAt = p.t;
    above = now;
  }
  return { hits, lastAt, high, atNow: above, hours: (points[points.length - 1].t - points[0].t) / 3600 };
}

function ago(t: number) {
  const min = Math.max(1, Math.round((Date.now() / 1000 - t) / 60));
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h}h ago` : `${Math.round(h / 24)} days ago`;
}

// "the last 24 hours", or less when the server hasn't been up that long
export function windowLabel(r: Reach, wanted: '24h' | '7d') {
  const full = wanted === '24h' ? 24 : 168;
  if (r.hours >= full * 0.9) return wanted === '24h' ? 'the last 24 hours' : 'the last 7 days';
  const h = Math.max(1, Math.round(r.hours));
  return h >= 48 ? `the last ${Math.round(h / 24)} days of data` : `the last ${h} hours of data`;
}

const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

export function reachSentence(pair: Pair, target: number, r: Reach, wanted: '24h' | '7d') {
  const span = windowLabel(r, wanted);
  if (r.hits === 0) {
    const below = ((target - r.high) / target) * 100;
    return `Not reached in ${span}. The high was ${formatRate(pair, r.high)}, ${below.toFixed(2)}% below.`;
  }
  const when = r.atNow ? 'and the rate is there now' : `most recently ${ago(r.lastAt!)}`;
  return `Reached ${times(r.hits)} in ${span}, ${when}.`;
}

export function reachShort(r: Reach) {
  const span = windowLabel(r, '7d');
  return r.hits === 0 ? `not reached in ${span}` : `reached ${times(r.hits)} in ${span}`;
}
