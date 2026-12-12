import { markSigningIn } from './useHashView';
import { useCallback, useState } from 'react';
import { useCavos } from '@cavos/kit/react';
import { clearSession } from '../lib/session';
import { walletErrorText } from '../lib/walletErrors';
import { USDC_ISSUER } from '../lib/stellar';

export const CAVOS_APP_ID = import.meta.env.VITE_CAVOS_APP_ID ?? '';

export function useWallet() {
  const cavos = useCavos();
  const [trustlinePending, setTrustlinePending] = useState(false);

  const stellar = cavos.wallet?.chain === 'stellar' ? cavos.wallet : null;
  const address = cavos.address && cavos.address.startsWith('G') ? cavos.address : null;

  // Sponsored by the Cavos relayer, so it works on an account holding 0 XLM.
  const addUsdcTrustline = useCallback(async () => {
    if (!stellar) throw new Error('Wallet not connected');
    setTrustlinePending(true);
    try {
      await stellar.create();
      await stellar.addTrustline({ code: 'USDC', issuer: USDC_ISSUER });
    } finally {
      setTrustlinePending(false);
    }
  }, [stellar]);

  // Cavos runs its device check before its own payments, but not before signXdr.
  // Run it here so a browser without the key gets the real next step, not a raw error.
  const signXdr = useCallback(
    async (xdr: string) => {
      if (!stellar) throw new Error('Wallet not connected');
      if (cavos.walletStatus.needsDeviceApproval) await cavos.authorizeDevice();
      return stellar.signXdr(xdr);
    },
    [stellar, cavos],
  );

  const [passkeyPending, setPasskeyPending] = useState(false);
  const withPasskey = useCallback(async (fn: () => Promise<void>) => {
    setPasskeyPending(true);
    try {
      await fn();
    } finally {
      setPasskeyPending(false);
    }
  }, []);

  return {
    configured: Boolean(CAVOS_APP_ID),
    address,
    user: cavos.user,
    isAuthenticated: cavos.isAuthenticated,
    connecting: cavos.isLoading || cavos.walletStatus.isDeploying,
    needsDeviceApproval: cavos.walletStatus.needsDeviceApproval,
    // how a new browser gets the key: 'enclave' restores it from the login, the others need a step from the user
    deviceAuthorization: cavos.deviceAuthorization,
    authorizingDevice: cavos.authorizingDevice,
    authorizeDevice: cavos.authorizeDevice,
    backedUp: cavos.walletStatus.recovery.protected,
    signInAgain: async () => {
      await cavos.logout();
      markSigningIn();
      cavos.clearAuthError();
      cavos.openModal();
    },
    hasPasskey: cavos.walletStatus.hasPasskey,
    // on a browser that doesn't: restore the key from the synced passkey
    approveWithPasskey: () => withPasskey(cavos.approveDeviceWithPasskey),
    passkeyPending,
    authError: cavos.authError ? walletErrorText(cavos.authError) : null,
    signIn: () => {
      markSigningIn();
      cavos.clearAuthError();
      cavos.openModal();
    },
    // the wallet object exists only once Cavos has set it up in this tab
    walletReady: Boolean(stellar),
    signOut: async () => {
      if (address) clearSession(address);
      await cavos.logout();
    },
    addUsdcTrustline,
    signXdr,
    trustlinePending,
  };
}

export type Wallet = ReturnType<typeof useWallet>;
