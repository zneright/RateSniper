import { TelegramAlerts } from './components/TelegramAlerts';
import { AccountCard } from './components/AccountCard';
import { LogoLoader } from './components/Logo';
import { Shell } from './components/Shell';
import { useBalances } from './hooks/useBalances';
import { useHashView, type View } from './hooks/useHashView';
import { useHealth } from './hooks/useHealth';
import { useRates } from './hooks/useRates';
import { useSnipes } from './hooks/useSnipes';
import { useWallet } from './hooks/useWallet';
import { lazy, Suspense, useEffect } from 'react';
import { CreateSnipe } from './views/CreateSnipe';
import { Snipes } from './views/Snipes';
import { Vault } from './views/Vault';

const Landing = lazy(() => import('./landing/Landing'));

export default function App() {
  const [view, go] = useHashView();
  if (view === 'home') {
    return (
      <Suspense
        fallback={
          <div className="grid min-h-screen place-items-center bg-bg">
            <LogoLoader />
          </div>
        }
      >
        <Landing onOpenApp={() => go('vault')} onTryDemo={() => go('new')} />
      </Suspense>
    );
  }
  return <AppShell view={view} go={go} />;
}

// the app proper; its hooks (wallet, polling) only run once someone opens it
function AppShell({ view, go }: { view: Exclude<View, 'home'>; go: (v: View) => void }) {
  useEffect(() => {
    document.title = 'RateSniper';
  }, []);
  const { status: apiStatus, health } = useHealth();
  const { rates, status: feedStatus, oracleTime } = useRates();
  const wallet = useWallet();
  const { balances, loading: balancesLoading, error: balancesError, refresh } = useBalances(wallet.address);
  // no wallet yet: snipes go under a shared guest owner so the demo still works
  const snipeState = useSnipes(wallet.address ?? 'guest', wallet.address ? wallet.signXdr : undefined);
  const { snipes, create, simulate, cancel, fund, pending } = snipeState;

  const watchingCount = snipes.filter((s) => s.status === 'WATCHING').length;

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
