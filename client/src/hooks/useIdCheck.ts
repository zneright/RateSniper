import { useCallback, useEffect, useState } from 'react';
import { getIdentity, startIdCheck, type Identity } from '../lib/api';
import type { Pair } from '../lib/types';

const ASK_AGAIN_MS = 6_000;
const GIVE_UP_MS = 15 * 60_000;

// Gaian checks the ID of whoever sends, once, on its own page. This opens the page and keeps
// looking until there's an answer for the country that matters (or for all of them).
export function useIdCheck(pair?: Pair, first: Identity | null = null) {
  const [id, setId] = useState(first);
  const [link, setLink] = useState<string | null>(null);
  const [waitingSince, setWaitingSince] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(
    () =>
      getIdentity().then(
        (next) => {
          setId(next);
          setProblem(null);
        },
        (err) => setProblem(err instanceof Error ? err.message : String(err)),
      ),
    [],
  );
  useEffect(() => void load(), [load]);

  const statuses = pair ? [id?.markets[pair]] : Object.values(id?.markets ?? {});
  const done = statuses.length > 0 && statuses.every((s) => s === 'APPROVED' || s === 'REJECTED');

  // they're doing the check in another tab
  useEffect(() => {
    if (!waitingSince || done) return;
    const timer = window.setInterval(() => {
      if (Date.now() - waitingSince > GIVE_UP_MS) return window.clearInterval(timer);
      if (!document.hidden) void load();
    }, ASK_AGAIN_MS);
    const back = () => !document.hidden && void load();
    document.addEventListener('visibilitychange', back);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', back);
    };
  }, [waitingSince, done, load]);

  const start = async () => {
    // opened during the click, or the browser blocks it
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    setBusy(true);
    setProblem(null);
    try {
      const { url } = await startIdCheck();
      setLink(url);
      setWaitingSince(Date.now());
      if (url && tab) tab.location.replace(url);
      else tab?.close();
      if (!url) await load();
    } catch (err) {
      tab?.close();
      setProblem(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return { id, link, busy, problem, done, load, start, waiting: !done && (waitingSince !== null || statuses.includes('PENDING')) };
}

export type IdCheckState = ReturnType<typeof useIdCheck>;
