import { markSigningIn, type View } from './useHashView';
import { useCallback, useRef, useState } from 'react';
import { useCavos } from '@cavos/kit/react';
import { clearSession } from '../lib/session';
import { walletErrorText } from '../lib/walletErrors';
import { authChallenge, endSession, type DepositRequest, type WalletProof } from '../lib/api';
import { answerWithPasskey, signPasskeyTransfer } from '../lib/passkey';
import { withdraw } from '../lib/escrow';
import { USDC_ISSUER } from '../lib/stellar';
import type { EscrowRef } from '../lib/types';
import { usePasskey } from './usePasskey';

export const CAVOS_APP_ID = import.meta.env.VITE_CAVOS_APP_ID ?? '';

export function useWallet() {
  const cavos = useCavos();
  const [trustlinePending, setTrustlinePending] = useState(false);

  const stellar = cavos.wallet?.chain === 'stellar' ? cavos.wallet : null;
  const passkey = usePasskey();
  const [dialogOpen, setDialogOpen] = useState(false);
  const loginTarget = useRef<View>('vault');
  const viaPasskey = passkey.wallet !== null;
  const address = passkey.wallet?.address ?? (cavos.address && cavos.address.startsWith('G') ? cavos.address : null);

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

  const signDeposit = useCallback((d: DepositRequest) => ('call' in d ? signPasskeyTransfer(d.call) : signXdr(d.xdr)), [signXdr]);

  const takeBack = useCallback((e: EscrowRef) => withdraw(address!, e, signXdr), [address, signXdr]);

  // a login alone can't change who gets paid, the wallet has to sign for it
  const approve = useCallback(async (): Promise<WalletProof> => {
    if (viaPasskey) return answerWithPasskey();
    const { transaction } = await authChallenge(address!);
    return { transaction: await signXdr(transaction) };
  }, [viaPasskey, address, signXdr]);

  const signInWithCavos = () => {
    setDialogOpen(false);
    markSigningIn(loginTarget.current);
    cavos.clearAuthError();
    cavos.openModal();
  };
  const closeDialog = useCallback(() => setDialogOpen(false), []);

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
    viaPasskey,
    user: viaPasskey ? null : cavos.user,
    isAuthenticated: cavos.isAuthenticated,
    connecting: !viaPasskey && (cavos.isLoading || cavos.walletStatus.isDeploying),
    needsDeviceApproval: !viaPasskey && cavos.walletStatus.needsDeviceApproval,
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
    // opens our dialog, which offers Cavos or a passkey
    signIn: (to: View = 'vault') => {
      loginTarget.current = to;
      passkey.clearError();
      setDialogOpen(true);
    },
    signInWithCavos,
    signInDialog: { open: dialogOpen && !address, close: closeDialog, passkey },
    // the wallet object exists only once Cavos has set it up in this tab
    walletReady: viaPasskey || Boolean(stellar),
    signOut: async () => {
      if (viaPasskey) return passkey.signOut();
      if (address) {
        endSession();
        clearSession(address);
      }
      await cavos.logout();
    },
    addUsdcTrustline,
    signXdr,
    signDeposit,
    takeBack,
    approve,
    trustlinePending,
  };
}

export type Wallet = ReturnType<typeof useWallet>;
// what the dashboard gets: there's always an address
export type LoggedInWallet = Wallet & { address: string };
