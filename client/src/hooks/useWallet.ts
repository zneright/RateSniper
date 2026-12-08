import { useCallback, useState } from 'react';
import { useCavos } from '@cavos/kit/react';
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

  return {
    configured: Boolean(CAVOS_APP_ID),
    address,
    user: cavos.user,
    isAuthenticated: cavos.isAuthenticated,
    connecting: cavos.isLoading || cavos.walletStatus.isDeploying,
    needsDeviceApproval: cavos.walletStatus.needsDeviceApproval,
    authError: cavos.authError,
    signIn: () => {
      cavos.clearAuthError();
      cavos.openModal();
    },
    signOut: cavos.logout,
    addUsdcTrustline,
    trustlinePending,
  };
}

export type Wallet = ReturnType<typeof useWallet>;
