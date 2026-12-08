import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchBalances, type AccountBalances } from '../lib/stellar';

export function useBalances(address: string | null, intervalMs = 20_000) {
  const [balances, setBalances] = useState<AccountBalances | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ctrl = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    if (!address) return;
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setLoading(true);
    try {
      const b = await fetchBalances(address, c.signal);
      if (c.signal.aborted) return;
      setBalances(b);
      setError(null);
    } catch (err) {
      if (c.signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Could not load balances');
    } finally {
      if (!c.signal.aborted) setLoading(false);
    }
  }, [address]);

  useEffect(() => {
    setBalances(null);
    setError(null);
    if (!address) return;

    refresh();
    const id = window.setInterval(refresh, intervalMs);
    return () => {
      window.clearInterval(id);
      ctrl.current?.abort();
    };
  }, [address, intervalMs, refresh]);

  return { balances, loading, error, refresh };
}
