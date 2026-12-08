import { useCallback, useEffect, useState } from 'react';
import type { Snipe, SnipeDraft } from '../lib/types';

const KEY = 'ratesniper:snipes';

function load(): Snipe[] {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// Local-only until the server endpoints exist. Same shape as the server's Snipe
// so swapping the storage layer later doesn't touch the views.
export function useSnipes(owner: string) {
  const [snipes, setSnipes] = useState<Snipe[]>(load);
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(snipes));
  }, [snipes]);

  const create = useCallback(
    async (draft: SnipeDraft) => {
      const snipe: Snipe = {
        ...draft,
        id: crypto.randomUUID(),
        owner,
        status: 'WATCHING',
        createdAt: new Date().toISOString(),
      };
      setSnipes((prev) => [snipe, ...prev]);
      return snipe;
    },
    [owner],
  );

  const simulate = useCallback(async (id: string) => {
    setPending(id);
    await new Promise((r) => setTimeout(r, 900));
    setSnipes((prev) =>
      prev.map((s) =>
        s.id === id && s.status === 'WATCHING'
          ? {
              ...s,
              status: 'EXECUTED',
              executedAt: new Date().toISOString(),
              executedRate: s.targetRate,
            }
          : s,
      ),
    );
    setPending(null);
  }, []);

  return { snipes, create, simulate, pending };
}
