import type { Pair, PricePoint } from './types';
import { formatRate } from './format';
import { t } from '../i18n';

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

function ago(ts: number) {
  const min = Math.max(1, Math.round((Date.now() / 1000 - ts) / 60));
  if (min < 60) return t('{n} min ago', { n: min });
  const h = Math.round(min / 60);
  return h < 48 ? t('{n}h ago', { n: h }) : t('{n} days ago', { n: Math.round(h / 24) });
}

// "the last 24 hours", or less when the server hasn't been up that long
export function windowLabel(r: Reach, wanted: '24h' | '7d') {
  const full = wanted === '24h' ? 24 : 168;
  if (r.hours >= full * 0.9) return wanted === '24h' ? t('the last 24 hours') : t('the last 7 days');
  const h = Math.max(1, Math.round(r.hours));
  return h >= 48 ? t('the last {n} days of data', { n: Math.round(h / 24) }) : t('the last {n} hours of data', { n: h });
}

const times = (n: number) => (n === 1 ? t('once') : n === 2 ? t('twice') : t('{n} times', { n }));

export function reachSentence(pair: Pair, target: number, r: Reach, wanted: '24h' | '7d') {
  const span = windowLabel(r, wanted);
  if (r.hits === 0) {
    const below = ((target - r.high) / target) * 100;
    return t('Not reached in {span}. The high was {high}, {pct}% below.', { span, high: formatRate(pair, r.high), pct: below.toFixed(2) });
  }
  const when = r.atNow ? t('and the rate is there now') : t('most recently {ago}', { ago: ago(r.lastAt!) });
  return t('Reached {times} in {span}, {when}.', { times: times(r.hits), span, when });
}

export function reachShort(r: Reach) {
  const span = windowLabel(r, '7d');
  return r.hits === 0 ? t('not reached in {span}', { span }) : t('reached {times} in {span}', { times: times(r.hits), span });
}
