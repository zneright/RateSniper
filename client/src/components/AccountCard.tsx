import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '../i18n';
import type { Wallet } from '../hooks/useWallet';
import { formatAmount, shortAddress } from '../lib/format';
import { explorerAccountUrl, fundWithFriendbot, type AccountBalances } from '../lib/stellar';
import { CopyButton } from './CopyButton';
import { Icon, type IconName } from './Icon';
import { useToast } from './Toast';
import { Button, Card, Spinner, cx } from './ui';
import { walletErrorText } from '../lib/walletErrors';

const errorText = (err: unknown) => walletErrorText(err);

export function AccountCard({
  wallet,
  balances,
  balancesLoading,
  balancesError,
  onRefresh,
  onNewSnipe,
}: {
  wallet: Wallet;
  balances: AccountBalances | null;
  balancesLoading: boolean;
  balancesError: string | null;
  onRefresh: () => Promise<void>;
  onNewSnipe: () => void;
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

  const firstLoad = balancesLoading && !balances;
  const xlm = balances ? formatAmount(balances.xlm, 2) : '—';
  const usdc = balances?.usdc != null ? formatAmount(balances.usdc, 2) : null;
  const needsFunding = balances && !balances.exists;
  const needsTrustline = balances?.exists && balances.usdc == null;

  return (
    <Card className="flex flex-col overflow-hidden lg:col-span-2">
      <div className="relative flex-1 overflow-hidden bg-navy px-6 pt-6 pb-5 text-white dark:bg-[#0f2c52]">
        <div className="relative">
          {!wallet.configured ? (
            <SignedOut
              title="Wallet login is off"
              body={
                <>
                  Add <code className="font-mono">VITE_CAVOS_APP_ID</code> to <code className="font-mono">client/.env</code> and
                  restart the dev server.
                </>
              }
            />
          ) : wallet.address ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[13px] text-white/70">{wallet.user?.email ?? t('Your wallet')}</p>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-white/10 px-2.5 py-1 font-mono text-[12px]" title={wallet.address}>
                    {shortAddress(wallet.address, 5)}
                  </span>
                  <CopyButton value={wallet.address} dark />
                </div>
              </div>

              <div className="mt-6 flex items-end gap-3">
                <p className="num text-[40px] leading-none font-semibold tracking-tight sm:text-[44px]">
                  {firstLoad ? <span className="inline-block h-10 w-40 animate-pulse rounded-lg bg-white/15 align-middle" /> : (usdc ?? xlm)}
                </p>
                {!firstLoad && <span className="pb-1 text-[15px] font-medium text-white/70">{usdc ? 'USDC' : 'XLM'}</span>}
              </div>
              <p className="num mt-2 text-[13px] text-white/70">
                {firstLoad
                  ? t('Loading balances…')
                  : usdc
                    ? `${xlm} XLM`
                    : needsFunding
                      ? t('Not on testnet yet. Fund it to get started.')
                      : needsTrustline
                        ? t('No USDC trustline yet')
                        : t('Testnet balance')}
              </p>

              <div className="mt-6 flex flex-wrap gap-5 sm:gap-7">
                <QuickAction icon="drop" label="Fund" busy={funding} highlight={!!needsFunding} onClick={fund} />
                <QuickAction icon="plus" label="New snipe" onClick={onNewSnipe} />
                {needsTrustline && (
                  <QuickAction icon="link" label="Add USDC" busy={wallet.trustlinePending} onClick={addTrustline} />
                )}
                <QuickAction icon="refresh" label="Refresh" busy={balancesLoading} onClick={() => void onRefresh()} />
                <QuickAction icon="external" label="Explorer" href={explorerAccountUrl(wallet.address)} />
              </div>
            </>
          ) : wallet.connecting ? (
            <div className="flex items-center gap-3 py-6 text-[15px] text-white/80">
              <Spinner /> Setting up your wallet…
            </div>
          ) : (
            <SignedOut
              title={t('Get a Stellar wallet in one step')}
              body={t('Sign in with email or Google. No seed phrase, no extension. You can still try snipes without it.')}
              action={
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={wallet.signIn}
                    className="h-10 rounded-full bg-white px-5 text-sm font-medium text-navy hover:bg-mist"
                  >
                    {t('Sign in')}
                  </button>
                  <button
                    onClick={onNewSnipe}
                    className="h-10 rounded-full border border-white/30 px-5 text-sm font-medium text-white hover:bg-white/10"
                  >
                    {t('Try a demo snipe')}
                  </button>
                </div>
              }
              error={wallet.authError}
            />
          )}
        </div>
      </div>

      {wallet.address && (balancesError || wallet.needsDeviceApproval) && (
        <div className="space-y-3 px-6 py-4">
          <DeviceNotice wallet={wallet} />
          {balancesError && <p className="text-[13px] text-negative">Couldn't load balances: {balancesError}</p>}
        </div>
      )}
    </Card>
  );
}

function QuickAction({
  icon,
  label,
  onClick,
  href,
  busy,
  highlight,
}: {
  icon: IconName;
  label: string;
  onClick?: () => void;
  href?: string;
  busy?: boolean;
  highlight?: boolean;
}) {
  const circle = cx(
    'flex size-11 items-center justify-center rounded-full transition-colors',
    highlight ? 'bg-white text-navy' : 'bg-white/10 text-white group-hover:bg-white/20',
  );
  const inner = (
    <>
      <span className={circle}>{busy ? <Spinner /> : <Icon name={icon} />}</span>
      <span className="text-[12px] font-medium text-white/85">{t(label)}</span>
    </>
  );
  const cls = 'group flex w-14 flex-col items-center gap-1.5 disabled:opacity-60';
  if (href) {
    return (
      <a href={href} target="_blank" rel="noreferrer" className={cls}>
        {inner}
      </a>
    );
  }
  return (
    <button type="button" onClick={onClick} disabled={busy} className={cls}>
      {inner}
    </button>
  );
}

function SignedOut({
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
    <div className="py-2">
      <p className="text-[13px] text-white/70">{t('Your wallet')}</p>
      <h2 className="mt-3 max-w-md text-[26px] leading-tight font-semibold tracking-tight">{title}</h2>
      <p className="mt-2 max-w-md text-[14px] leading-relaxed text-white/75">{body}</p>
      {action && <div className="mt-5">{action}</div>}
      {error && <p className="mt-3 text-[13px] text-[#ffc2bf]">{error}</p>}
    </div>
  );
}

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
        {t('Bringing your wallet over from your login. This takes a few seconds.')}
      </Notice>
    );
  }

  if (deviceAuthorization === 'enclave') {
    return (
      <Notice tone="warn" title="Couldn't set up this browser">
        {wallet.backedUp
          ? error
          : t('This wallet was made before backups were on. Open RateSniper once in the browser you first signed in with, and it will back itself up. Then this browser works too.')}
        <Button size="sm" className="mt-3" loading={wallet.authorizingDevice} onClick={restore}>
          {t('Try again')}
        </Button>
      </Notice>
    );
  }

  if (deviceAuthorization === 'enclave-needs-login') {
    return (
      <Notice tone="warn" title="Sign in again to use this browser">
        {t("Your session here is older than the backup, so it can't unlock the wallet. A fresh sign-in fixes it.")}
        <Button size="sm" className="mt-3" onClick={() => void wallet.signInAgain()}>
          {t('Sign in again')}
        </Button>
      </Notice>
    );
  }

  return (
    <Notice tone="warn" title="This browser can't sign for your wallet yet">
      {wallet.hasPasskey
        ? t('Use the passkey you added to bring your wallet key to this browser.')
        : t('Your wallet key lives in the browser you first signed in with. Make deposits from that browser. Balances still show here.')}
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
          {t('Use my passkey')}
        </Button>
      )}
    </Notice>
  );
}

function Notice({ tone, title, children }: { tone: 'warn' | 'muted'; title: string; children: ReactNode }) {
  const box = tone === 'warn' ? 'border-warn/25 bg-warn/[0.07]' : 'border-line bg-raised';
  return (
    <div className={`rounded-xl border px-4 py-3 text-[13px] ${box}`}>
      <p className={`flex items-center gap-2 font-medium ${tone === 'warn' ? 'text-warn' : 'text-fg'}`}>
        {tone === 'muted' && <Spinner />}
        {t(title)}
      </p>
      <div className="mt-1 text-muted">{children}</div>
    </div>
  );
}
