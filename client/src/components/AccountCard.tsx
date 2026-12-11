import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Wallet } from '../hooks/useWallet';
import { formatAmount } from '../lib/format';
import { explorerAccountUrl, fundWithFriendbot, type AccountBalances } from '../lib/stellar';
import { CopyButton } from './CopyButton';
import { useToast } from './Toast';
import { Button, Card, CardHeader, Spinner } from './ui';

function Balance({ label, value, sub, loading }: { label: string; value: string; sub: string; loading?: boolean }) {
  return (
    <div className="px-5 py-4">
      <p className="flex items-center gap-2 text-xs text-muted">
        {label}
        {loading && <Spinner className="size-2.5 text-faint" />}
      </p>
      <p className="num mt-1.5 text-2xl font-medium tracking-tight">{value}</p>
      <p className="mt-0.5 text-xs text-faint">{sub}</p>
    </div>
  );
}

function errorText(err: unknown) {
  return err instanceof Error ? err.message : 'Something went wrong';
}

export function AccountCard({
  wallet,
  balances,
  balancesLoading,
  balancesError,
  onRefresh,
}: {
  wallet: Wallet;
  balances: AccountBalances | null;
  balancesLoading: boolean;
  balancesError: string | null;
  onRefresh: () => Promise<void>;
}) {
  const [funding, setFunding] = useState(false);
  const toast = useToast();

  const fund = async () => {
    if (!wallet.address) return;
    setFunding(true);
    try {
      const result = await fundWithFriendbot(wallet.address);
      toast(
        result === 'funded'
          ? { tone: 'ok', title: 'Wallet funded', body: 'Friendbot sent 10,000 test XLM.' }
          : { title: 'Already funded', body: 'Friendbot only funds new accounts.' },
      );
      await onRefresh();
    } catch (err) {
      toast({ tone: 'error', title: 'Friendbot failed', body: errorText(err) });
    } finally {
      setFunding(false);
    }
  };

  const addTrustline = async () => {
    try {
      await wallet.addUsdcTrustline();
      toast({ tone: 'ok', title: 'USDC trustline added', body: 'This account can now hold testnet USDC.' });
      await onRefresh();
    } catch (err) {
      toast({ tone: 'error', title: 'Trustline failed', body: errorText(err) });
    }
  };

  const xlm = balances ? formatAmount(balances.xlm, 2) : '—';
  const usdc = balances?.usdc != null ? formatAmount(balances.usdc, 2) : '—';
  const usdcSub = !balances ? 'Testnet USDC' : balances.usdc == null ? 'No trustline yet' : 'Testnet USDC';

  return (
    <Card className="lg:col-span-2">
      <CardHeader
        title="Stellar account"
        description={
          wallet.user?.email ? `Signed in as ${wallet.user.email}` : 'Seedless wallet on Stellar testnet'
        }
        action={
          wallet.address && (
            <Button size="sm" variant="ghost" onClick={onRefresh} disabled={balancesLoading}>
              Refresh
            </Button>
          )
        }
      />

      <div className="px-5 py-5">
        {!wallet.configured ? (
          <Empty
            title="Wallet login is off"
            body={
              <>
                Add <code className="font-mono text-fg">VITE_CAVOS_APP_ID</code> to{' '}
                <code className="font-mono text-fg">client/.env</code> and restart the dev server.
              </>
            }
          />
        ) : wallet.address ? (
          <div className="space-y-4">
            <div>
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs text-muted">Address</p>
                <span className="text-xs text-faint">
                  {!balances ? '' : balances.exists ? 'Active on testnet' : 'Not on-chain yet'}
                </span>
              </div>
              <p className="mt-1.5 font-mono text-[13px] leading-relaxed break-all">{wallet.address}</p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <CopyButton value={wallet.address} />
                <a
                  href={explorerAccountUrl(wallet.address)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-7 items-center rounded border border-line-strong px-2 text-xs text-muted hover:text-fg"
                >
                  View on explorer ↗
                </a>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
              <Button
                size="sm"
                variant={balances && !balances.exists ? 'primary' : 'secondary'}
                loading={funding}
                onClick={fund}
              >
                Fund testnet wallet (Friendbot)
              </Button>
              {balances?.exists && balances.usdc == null && (
                <Button size="sm" loading={wallet.trustlinePending} onClick={addTrustline}>
                  Add USDC trustline
                </Button>
              )}
            </div>

            <DeviceNotice wallet={wallet} />

            {balancesError && <p className="text-xs text-negative">Couldn't load balances: {balancesError}</p>}
          </div>
        ) : wallet.connecting ? (
          <div className="flex items-center gap-3 rounded-md border border-line-strong px-4 py-4 text-sm text-muted">
            <Spinner /> Setting up your wallet…
          </div>
        ) : (
          <Empty
            title="Not connected"
            body="Sign in with email or Google to get a Stellar address. No seed phrase, no extension."
            action={
              <Button size="sm" variant="primary" onClick={wallet.signIn}>
                Sign in
              </Button>
            }
            error={wallet.authError}
          />
        )}
      </div>

      <div className="grid grid-cols-2 border-t border-line">
        <div className="border-r border-line">
          <Balance label="XLM" value={xlm} sub="Native balance" loading={balancesLoading && !balances} />
        </div>
        <Balance label="USDC" value={usdc} sub={usdcSub} loading={balancesLoading && !balances} />
      </div>
    </Card>
  );
}

function Empty({
  title,
  body,
  action,
  error,
}: {
  title: string;
  body: ReactNode;
  action?: ReactNode;
  error?: string | null;
}) {
  return (
    <div className="rounded-md border border-dashed border-line-strong px-4 py-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm">{title}</p>
          <p className="mt-0.5 text-[13px] text-muted">{body}</p>
        </div>
        {action}
      </div>
      {error && <p className="mt-3 text-xs text-negative">{error}</p>}
    </div>
  );
}

// Cavos keeps the wallet key in the browser that created it. Another browser can
// A browser that hasn't held this wallet before needs its key. With social recovery on,
// Cavos restores it from the login on its own; this shows that happening and the rare way out.
function DeviceNotice({ wallet }: { wallet: Wallet }) {
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const tried = useRef(false);
  const { needsDeviceApproval, deviceAuthorization, authorizeDevice } = wallet;

  const restore = useCallback(async () => {
    setError(null);
    try {
      await authorizeDevice();
      toast({ tone: 'ok', title: 'This browser is ready', body: 'Your wallet can sign here now.' });
    } catch (err) {
      setError(errorText(err));
    }
  }, [authorizeDevice, toast]);

  useEffect(() => {
    if (!needsDeviceApproval) {
      tried.current = false;
      return;
    }
    if (deviceAuthorization !== 'enclave' || tried.current) return;
    tried.current = true;
    void restore();
  }, [needsDeviceApproval, deviceAuthorization, restore]);

  if (!needsDeviceApproval) return null;

  if (deviceAuthorization === 'enclave' && !error) {
    return (
      <Notice tone="muted" title="Setting up this browser…">
        Bringing your wallet over from your login. This takes a few seconds.
      </Notice>
    );
  }

  if (deviceAuthorization === 'enclave') {
    return (
      <Notice tone="warn" title="Couldn't set up this browser">
        {wallet.backedUp
          ? error
          : 'This wallet was made before backups were on. Open RateSniper once in the browser you first signed in with, and it will back itself up. Then this browser works too.'}
        <Button size="sm" className="mt-3" loading={wallet.authorizingDevice} onClick={restore}>
          Try again
        </Button>
      </Notice>
    );
  }

  if (deviceAuthorization === 'enclave-needs-login') {
    return (
      <Notice tone="warn" title="Sign in again to use this browser">
        Your session here is older than the backup, so it can't unlock the wallet. A fresh sign-in fixes it.
        <Button size="sm" className="mt-3" onClick={() => void wallet.signInAgain()}>
          Sign in again
        </Button>
      </Notice>
    );
  }

  return (
    <Notice tone="warn" title="This browser can't sign for your wallet yet">
      {wallet.hasPasskey
        ? 'Use the passkey you added to bring your wallet key to this browser.'
        : 'Your wallet key lives in the browser you first signed in with. Make deposits from that browser. Balances still show here.'}
      {wallet.hasPasskey && (
        <Button
          size="sm"
          className="mt-3"
          loading={wallet.passkeyPending}
          onClick={async () => {
            try {
              await wallet.approveWithPasskey();
              toast({ tone: 'ok', title: 'This browser can sign now' });
            } catch (err) {
              toast({ tone: 'error', title: 'Passkey step failed', body: errorText(err) });
            }
          }}
        >
          Use my passkey
        </Button>
      )}
    </Notice>
  );
}

function Notice({ tone, title, children }: { tone: 'warn' | 'muted'; title: string; children: ReactNode }) {
  const box = tone === 'warn' ? 'border-warn/25 bg-warn/[0.06]' : 'border-line bg-raised';
  return (
    <div className={`rounded-md border px-3 py-3 text-[13px] ${box}`}>
      <p className={`flex items-center gap-2 ${tone === 'warn' ? 'text-warn' : 'text-fg'}`}>
        {tone === 'muted' && <Spinner />}
        {title}
      </p>
      <div className="mt-1 text-muted">{children}</div>
    </div>
  );
}
