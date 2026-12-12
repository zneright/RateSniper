import { TelegramAlerts } from './components/TelegramAlerts';
import { AccountCard } from './components/AccountCard';
import { LogoLoader } from './components/Logo';
import { SignInDialog } from './components/SignInDialog';
import { Shell } from './components/Shell';
import { useBalances } from './hooks/useBalances';
import { receiptId, useHashView, type View } from './hooks/useHashView';
import { useHealth } from './hooks/useHealth';
import { useRates } from './hooks/useRates';
import { useSession } from './hooks/useSession';
import { useSnipes } from './hooks/useSnipes';
import { useWallet } from './hooks/useWallet';
import { useLang } from './i18n';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { CreateSnipe } from './views/CreateSnipe';
import { Snipes } from './views/Snipes';
import { Vault } from './views/Vault';

const Landing = lazy(() => import('./landing/Landing'));
const Receipt = lazy(() => import('./views/Receipt'));

export default function App() {
  const [view, go] = useHashView();
  const [loginAsked, setLoginAsked] = useState(false);
  useLang(); // re-render everything when the language changes
  if (view === 'receipt') {
    return (
      <Suspense fallback={<div className="min-h-screen bg-bg" />}>
        <Receipt id={receiptId() ?? ''} onOpenApp={() => go('home')} />
      </Suspense>
    );
  }
  if (view === 'home') {
    return (
      <Suspense
        fallback={
          <div className="grid min-h-screen place-items-center bg-bg">
            <LogoLoader />
          </div>
        }
      >
        <Landing
          onLogin={() => {
            setLoginAsked(true);
            go('vault');
          }}
          onTryDemo={() => go('new')}
        />
      </Suspense>
    );
  }
  return <AppShell view={view} go={go} loginAsked={loginAsked} onLoginShown={() => setLoginAsked(false)} />;
}

// the app proper; its hooks (wallet, polling) only run once someone opens it
function AppShell({
  view,
  go,
  loginAsked,
  onLoginShown,
}: {
  view: Exclude<View, 'home' | 'receipt'>;
  go: (v: View) => void;
  loginAsked: boolean;
  onLoginShown: () => void;
}) {
  useEffect(() => {
    document.title = 'RateSniper';
  }, []);
  const { status: apiStatus, health } = useHealth();
  const { rates, status: feedStatus, oracleTime } = useRates();
  const wallet = useWallet();
  // came from a Log in button on the landing page; someone already logged in just lands here
  useEffect(() => {
    if (!loginAsked || wallet.connecting) return;
    if (!wallet.address) wallet.signIn();
    onLoginShown();
  }, [loginAsked, wallet, onLoginShown]);
  const { balances, loading: balancesLoading, error: balancesError, refresh } = useBalances(wallet.address);
  // a signed-in wallet proves it holds its key before the server shows or changes its snipes
  const session = useSession(wallet.address, wallet.signXdr, wallet.walletReady && !wallet.connecting && !wallet.needsDeviceApproval);
  const gate = useMemo(
    () => ({
      ready: !wallet.address || session.ready,
      message:
        session.state === 'blocked'
          ? "This browser can't sign for your wallet, so your snipes stay private here. Open RateSniper in the browser you first signed in with."
          : session.state === 'error'
            ? `Couldn't confirm this wallet is yours. ${session.error ?? ''}`.trim()
            : null,
      retry: session.retry,
    }),
    [wallet.address, session.ready, session.state, session.error, session.retry],
  );
  // no wallet yet: snipes go under a shared guest owner so the demo still works
  const snipeState = useSnipes(wallet.address ?? 'guest', wallet.address ? wallet.signDeposit : undefined, gate);
  const { snipes, create, simulate, cancel, fund, edit, nextMonth, pending } = snipeState;

  // a deposit or refund just landed, so don't wait for the next balance poll
  const moved = snipes.map((s) => `${s.deposit?.txHash ?? ''}${s.refund?.txHash ?? ''}`).join();
  useEffect(() => void refresh(), [moved, refresh]);

  const watchingCount = snipes.filter((s) => s.status === 'WATCHING' && s.kind !== 'plan').length;

  return (
    <Shell
      view={view}
      onNavigate={go}
      wallet={wallet}
      rates={rates}
      feed={feedStatus}
      oracleTime={oracleTime}
      apiStatus={apiStatus}
      watchingCount={watchingCount}
    >
        <SignInDialog wallet={wallet} />
        {view === 'vault' && (
          <Vault
            account={
              <AccountCard
                wallet={wallet}
                balances={balances}
                balancesLoading={balancesLoading}
                balancesError={balancesError}
                onNewSnipe={() => go('new')}
                onRefresh={refresh}
              />
            }
            alerts={<TelegramAlerts owner={wallet.address} />}
            rates={rates}
            snipes={snipes}
            loading={snipeState.loading}
            onNewSnipe={() => go('new')}
          />
        )}
        {view === 'new' && (
          <CreateSnipe
            rates={rates}
            signedIn={Boolean(wallet.address)}
            cantSign={wallet.needsDeviceApproval}
            onCreate={async (draft) => {
              await create(draft);
              go('snipes');
            }}
          />
        )}
        {view === 'snipes' && (
          <Snipes
            snipes={snipes}
            rates={rates}
            loading={snipeState.loading}
            error={snipeState.error}
            onRetry={snipeState.retry}
            onEdit={edit}
            onNextMonth={nextMonth}
            pending={pending}
            payoutProvider={health?.payout.provider}
            onSimulate={simulate}
            onCancel={cancel}
            onFund={fund}
            onNewSnipe={() => go('new')}
          />
        )}
    </Shell>
  );
}
