import { useEffect, useState } from 'react';
import { getHealth, type Health } from '../lib/api';

export type ApiStatus = 'checking' | 'online' | 'offline';

export function useHealth(intervalMs = 15_000) {
  const [status, setStatus] = useState<ApiStatus>('checking');
  const [health, setHealth] = useState<Health | null>(null);

  useEffect(() => {
    let cancelled = false;

    const check = async () => {
      try {
        const h = await getHealth();
        if (cancelled) return;
        setHealth(h);
        setStatus('online');
      } catch {
        if (!cancelled) setStatus('offline');
      }
    };

    check();
    const id = window.setInterval(check, intervalMs);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [intervalMs]);

  return { status, health };
}
