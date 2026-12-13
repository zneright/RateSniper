import { useCallback, useEffect, useState } from 'react';
import { addPasskey, getProfile, newPasskeyChallenge, resetPasskey, saveProfile, stopPasskeyReset, type Account, type Profile, type WalletProof } from '../lib/api';
import { answerWithPasskey, makeConfirmPasskey } from '../lib/passkey';

// What the server knows about the person behind the wallet, and the passkey that confirms
// their snipes. `signWallet` signs a server challenge with the wallet itself.
export function useProfile(owner: string, ready: boolean, signWallet: () => Promise<WalletProof>) {
  const [account, setAccount] = useState<Account | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    () =>
      getProfile().then(
        (a) => {
          setAccount(a);
          setError(null);
        },
        (err) => setError(err instanceof Error ? err.message : String(err)),
      ),
    [],
  );

  useEffect(() => {
    setAccount(null);
    if (ready) void load();
  }, [owner, ready, load]);

  // a Google or email wallet signs silently, so once there is a passkey it answers instead
  const keyId = account?.passkey.builtIn ? undefined : account?.passkey.keyId;
  const approve = useCallback((): Promise<WalletProof> => (keyId ? answerWithPasskey(keyId) : signWallet()), [keyId, signWallet]);

  const resetOpen = Boolean(account?.passkey.resetAt && Date.parse(account.passkey.resetAt) <= Date.now());

  return {
    account,
    error,
    load,
    approve,
    save: async (p: Profile) => setAccount(await saveProfile(p)),
    setUpPasskey: async () => {
      const proof = resetOpen ? await signWallet() : await approve();
      const { challenge } = await newPasskeyChallenge();
      const passkey = await makeConfirmPasskey(challenge, account?.profile?.name ?? 'RateSniper');
      setAccount(await addPasskey({ passkey, proof }));
    },
    askReset: async () => setAccount(await resetPasskey(await signWallet())),
    stopReset: async () => setAccount(await stopPasskeyReset()),
  };
}

export type ProfileState = ReturnType<typeof useProfile>;
