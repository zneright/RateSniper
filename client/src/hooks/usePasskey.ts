import { useCallback, useEffect, useState } from 'react';
import { createPasskey, currentPasskey, forgetPasskey, onPasskeyChange, signInWithPasskey } from '../lib/passkey';
import { walletErrorText } from '../lib/walletErrors';

export function usePasskey() {
  const [wallet, setWallet] = useState(currentPasskey);
  const [busy, setBusy] = useState<'create' | 'signin' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(
    () =>
      onPasskeyChange(() => {
        const next = currentPasskey();
        setWallet((prev) => (prev?.address === next?.address && prev?.keyId === next?.keyId ? prev : next));
      }),
    [],
  );

  const run = useCallback(async (kind: 'create' | 'signin', fn: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    try {
      await fn();
      return true;
    } catch (err) {
      setError(walletErrorText(err));
      return false;
    } finally {
      setBusy(null);
    }
  }, []);

  return {
    wallet,
    busy,
    error,
    clearError: useCallback(() => setError(null), []),
    create: useCallback(() => run('create', createPasskey), [run]),
    signIn: useCallback(() => run('signin', signInWithPasskey), [run]),
    signOut: forgetPasskey,
  };
}
