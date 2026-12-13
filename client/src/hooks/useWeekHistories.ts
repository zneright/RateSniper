import { useEffect, useState } from 'react';
import { getRateHistory } from '../lib/api';
import type { Pair, PricePoint } from '../lib/types';

// A week of prices for each pair someone is watching, for the "reached N times" line.
export function useWeekHistories(pairs: Pair[]) {
  const [week, setWeek] = useState<Partial<Record<Pair, PricePoint[]>>>({});
  const key = [...new Set(pairs)].sort().join(',');

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    const load = () => {
      for (const pair of key.split(',') as Pair[]) {
        getRateHistory(pair, '7d').then(
          (points) => !cancelled && setWeek((w) => ({ ...w, [pair]: points })),
          () => undefined,
        );
      }
    };
    load();
    const id = window.setInterval(load, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [key]);

  return week;
}
