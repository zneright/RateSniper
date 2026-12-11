import { useEffect, useState } from 'react';
import { getRateHistory } from '../lib/api';
import type { HistoryRange, Pair, PricePoint } from '../lib/types';

// Reflector publishes every 5 minutes, so a minute is plenty
export function useRateHistory(pair: Pair, range: HistoryRange, intervalMs = 60_000) {
  const [points, setPoints] = useState<PricePoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setPoints([]);

    const load = async () => {
      try {
        const next = await getRateHistory(pair, range);
        if (cancelled) return;
        setPoints(next);
        setError(null);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load history');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    load();
    const id = window.setInterval(load, intervalMs);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [pair, range, intervalMs]);

  return { points, loading, error };
}
