import { useEffect, useState } from 'react';
import { getRates } from '../lib/api';
import type { RateMap } from '../lib/types';

// live: every pair fresh from Reflector. stale: at least one pair is served
// from cache. offline: our server is unreachable, showing the last values we had.
export type FeedStatus = 'loading' | 'live' | 'stale' | 'offline';

export function useRates(intervalMs = 30_000) {
  const [rates, setRates] = useState<RateMap>({});
  const [status, setStatus] = useState<FeedStatus>('loading');
  const [oracleTime, setOracleTime] = useState<string | null>(null);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const snap = await getRates();
        if (cancelled) return;
        const map: RateMap = {};
        for (const r of snap.rates) map[r.pair] = r;
        setRates(map);
        setStatus(snap.stale ? 'stale' : 'live');
        const times = snap.rates.map((r) => r.oracleTime).filter((t): t is string => !!t).sort();
        setOracleTime(times.at(-1) ?? null);
        setCheckedAt(snap.updatedAt);
      } catch {
        if (!cancelled) setStatus('offline');
      }
    };

    load();
    const id = window.setInterval(load, intervalMs);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [intervalMs]);

  return { rates, status, oracleTime, checkedAt };
}
