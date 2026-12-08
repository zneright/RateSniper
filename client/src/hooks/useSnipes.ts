import { useCallback, useEffect, useRef, useState } from 'react';
import { createSnipe, listSnipes, simulateSnipe } from '../lib/api';
import type { Snipe, SnipeDraft } from '../lib/types';

// The server owns snipes now. We poll so executions done by the background
// worker show up without a refresh.
export function useSnipes(owner: string, intervalMs = 10_000) {
  const [snipes, setSnipes] = useState<Snipe[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const ownerRef = useRef(owner);
  ownerRef.current = owner;

  const refresh = useCallback(async () => {
    const forOwner = owner;
    try {
      const rows = await listSnipes(forOwner);
      if (ownerRef.current !== forOwner) return;
      setSnipes(rows);
      setError(null);
    } catch (err) {
      if (ownerRef.current === forOwner) setError(err instanceof Error ? err.message : 'Could not load snipes');
    } finally {
      if (ownerRef.current === forOwner) setLoading(false);
    }
  }, [owner]);

  useEffect(() => {
    setLoading(true);
    setSnipes([]);
    refresh();
    const id = window.setInterval(refresh, intervalMs);
    return () => window.clearInterval(id);
  }, [refresh, intervalMs]);

  const upsert = (s: Snipe) => setSnipes((prev) => [s, ...prev.filter((p) => p.id !== s.id)]);

  const create = useCallback(
    async (draft: SnipeDraft) => {
      const snipe = await createSnipe(owner, draft);
      upsert(snipe);
      return snipe;
    },
    [owner],
  );

  const simulate = useCallback(async (id: string) => {
    setPending(id);
    setSnipes((prev) => prev.map((s) => (s.id === id ? { ...s, status: 'EXECUTING' } : s)));
    try {
      const updated = await simulateSnipe(id);
      upsert(updated);
      return updated;
    } finally {
      setPending(null);
      refresh();
    }
  }, [refresh]);

  return { snipes, loading, error, create, simulate, pending, refresh };
}
