import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { authChallenge, authToken } from '../lib/api';
import { isVaultLoadError, walletErrorText } from '../lib/walletErrors';
import { onSessionChange, saveSession, sessionFor, setActiveAccount } from '../lib/session';

export type SessionState = 'none' | 'blocked' | 'signing' | 'ready' | 'error';

// Proves to the server that this browser holds the wallet's key: the server
// sends a challenge, the Cavos wallet signs it (no popup, nothing submitted),
// and the server hands back a 24-hour session.
export function useSession(account: string | null, signXdr: (xdr: string) => Promise<string>, canSign: boolean) {
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<SessionState>('none');
  const [error, setError] = useState<string | null>(null);
  // don't retry a failed attempt on its own, or a broken wallet would loop
  const failedFor = useRef<string | null>(null);
  const running = useRef<string | null>(null);
  // the Cavos vault sometimes takes too long on first load; one quiet retry covers most of those
  const retried = useRef(false);

  useEffect(() => onSessionChange(() => setVersion((v) => v + 1)), []);

  // before any effect in a child can send a request for this wallet
  useLayoutEffect(() => setActiveAccount(account), [account]);

  useEffect(() => {
    if (!account) {
      setState('none');
      return;
    }
    if (sessionFor(account)) {
      setState('ready');
      setError(null);
      return;
    }
    if (!canSign) {
      setState('blocked');
      return;
    }
    if (failedFor.current === account || running.current === account) return;

    running.current = account;
    setState('signing');
    (async () => {
      try {
        const { transaction } = await authChallenge(account);
        const session = await authToken(await signXdr(transaction));
        saveSession(account, session);
        setError(null);
        setState('ready');
      } catch (err) {
        running.current = null;
        if (isVaultLoadError(err) && !retried.current) {
          retried.current = true;
          window.setTimeout(() => setVersion((v) => v + 1), 3000);
          return;
        }
        failedFor.current = account;
        setError(walletErrorText(err, 'Could not confirm this wallet'));
        setState('error');
      } finally {
        running.current = null;
      }
    })();
  }, [account, canSign, signXdr, version]);

  const retry = useCallback(() => {
    failedFor.current = null;
    retried.current = false;
    setVersion((v) => v + 1);
  }, []);

  return { state, ready: state === 'ready', error, retry };
}

// for components that only need to know whether the session is there yet
export function useSessionReady(account: string | null) {
  const [, setTick] = useState(0);
  useEffect(() => onSessionChange(() => setTick((t) => t + 1)), []);
  return account ? sessionFor(account) !== null : false;
}
