import { useCallback, useEffect, useRef, useState } from 'react';
import { useToast } from '../components/Toast';
import { cancelSnipe, createSnipe, listSnipes, simulateSnipe } from '../lib/api';
import { formatRate } from '../lib/format';
import type { Snipe, SnipeDraft } from '../lib/types';

const PROVIDER = { fystack: 'Fystack', 'stellar-testnet': 'the testnet treasury' } as const;

const stateKey = (s: Snipe) => `${s.status}:${s.payout?.status ?? ''}`;

function paidLine(s: Snipe) {
  const p = s.payout;
  if (!p) return undefined;
  const amount = Number(p.amount);
  const sent = Number.isFinite(amount) ? `${amount.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${p.asset}` : p.asset;
  return `${s.pair} hit ${formatRate(s.pair, s.executedRate)}. Sent ${sent} via ${PROVIDER[p.provider]}.`;
}

// The server owns snipes. We poll so executions done by the background worker
// show up (and get announced) without a refresh.
export function useSnipes(owner: string, intervalMs = 10_000) {
  const toast = useToast();
  const [snipes, setSnipes] = useState<Snipe[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const ownerRef = useRef(owner);
  ownerRef.current = owner;
  // last state we've shown per snipe, null until the first load for this owner
  const seen = useRef<Map<string, string> | null>(null);
  const inFlight = useRef<string | null>(null);

  const announce = useCallback(
    (rows: Snipe[]) => {
      const prev = seen.current;
      seen.current = new Map(rows.map((s) => [s.id, stateKey(s)]));
      if (!prev) return;

      for (const s of rows) {
        const before = prev.get(s.id);
        // the demo panel reports its own result
        if (!before || before === stateKey(s) || s.id === inFlight.current) continue;

        if (s.status === 'EXECUTED' && s.payout?.status === 'SUCCESS') {
          toast({
            tone: 'ok',
            title: s.triggeredBy === 'oracle' && !before.endsWith(':PENDING') ? 'Target hit, payout sent' : 'Payout confirmed',
            body: paidLine(s),
            link: s.payout.explorerUrl ? { href: s.payout.explorerUrl, label: 'View transaction' } : undefined,
          });
        } else if (s.status === 'EXECUTED' && s.payout?.status === 'PENDING') {
          toast({ title: 'Target hit, payout pending', body: s.payout.note });
        } else if (s.status === 'FAILED') {
          toast({ tone: 'error', title: 'Payout failed', body: s.error });
        }
      }
    },
    [toast],
  );

  const refresh = useCallback(async () => {
    const forOwner = owner;
    try {
      const rows = await listSnipes(forOwner);
      if (ownerRef.current !== forOwner) return;
      announce(rows);
      setSnipes(rows);
      setError(null);
    } catch (err) {
      if (ownerRef.current === forOwner) setError(err instanceof Error ? err.message : 'Could not load snipes');
    } finally {
      if (ownerRef.current === forOwner) setLoading(false);
    }
  }, [owner, announce]);

  useEffect(() => {
    seen.current = null;
    setLoading(true);
    setSnipes([]);
    refresh();
    const id = window.setInterval(refresh, intervalMs);
    return () => window.clearInterval(id);
  }, [refresh, intervalMs]);

  const upsert = (s: Snipe) => {
    // we already show the result where the user clicked, don't toast it again on the next poll
    seen.current?.set(s.id, stateKey(s));
    setSnipes((prev) => [s, ...prev.filter((p) => p.id !== s.id)]);
  };

  const create = useCallback(
    async (draft: SnipeDraft) => {
      const snipe = await createSnipe(owner, draft);
      upsert(snipe);
      toast({
        tone: 'ok',
        title: 'Snipe is live',
        body: `Watching ${snipe.pair} for ${formatRate(snipe.pair, snipe.targetRate)} or better. Checked every minute.`,
      });
      return snipe;
    },
    [owner, toast],
  );

  const simulate = useCallback(
    async (id: string) => {
      setPending(id);
      inFlight.current = id;
      setSnipes((prev) => prev.map((s) => (s.id === id ? { ...s, status: 'EXECUTING' } : s)));
      try {
        const updated = await simulateSnipe(id);
        upsert(updated);
        return updated;
      } finally {
        inFlight.current = null;
        setPending(null);
        refresh();
      }
    },
    [refresh],
  );

  const cancel = useCallback(
    async (id: string) => {
      setPending(id);
      try {
        const updated = await cancelSnipe(id);
        upsert(updated);
        toast({ title: 'Snipe cancelled', body: `${updated.pair} at ${formatRate(updated.pair, updated.targetRate)} won't be sent.` });
      } catch (err) {
        toast({ tone: 'error', title: "Couldn't cancel", body: err instanceof Error ? err.message : undefined });
        refresh();
      } finally {
        setPending(null);
      }
    },
    [toast, refresh],
  );

  return { snipes, loading, error, create, simulate, cancel, pending, refresh };
}
