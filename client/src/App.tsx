import { TelegramAlerts } from './components/TelegramAlerts';
import { AccountCard } from './components/AccountCard';
import { Header } from './components/Header';
import { RateStrip } from './components/RateStrip';
import { useBalances } from './hooks/useBalances';
import { useHashView } from './hooks/useHashView';
import { useHealth } from './hooks/useHealth';
import { useRates } from './hooks/useRates';
import { useSnipes } from './hooks/useSnipes';
import { useWallet } from './hooks/useWallet';
import { CreateSnipe } from './views/CreateSnipe';
import { Snipes } from './views/Snipes';
import { Vault } from './views/Vault';

export default function App() {
  const [view, go] = useHashView();
  const { status: apiStatus, health } = useHealth();
  const { rates, status: feedStatus, oracleTime } = useRates();
  const wallet = useWallet();
  const { balances, loading: balancesLoading, error: balancesError, refresh } = useBalances(wallet.address);
  // no wallet yet: snipes go under a shared guest owner so the demo still works
  const snipeState = useSnipes(wallet.address ?? 'guest', wallet.address ? wallet.signXdr : undefined);
  const { snipes, create, simulate, cancel, fund, pending } = snipeState;

  const watchingCount = snipes.filter((s) => s.status === 'WATCHING').length;

  return (
    <div className="min-h-screen">
      <Header view={view} onNavigate={go} apiStatus={apiStatus} watchingCount={watchingCount} wallet={wallet} />
      <RateStrip rates={rates} status={feedStatus} oracleTime={oracleTime} />

      {apiStatus === 'offline' && (
        <div className="border-b border-line bg-negative/10">
          <p className="mx-auto max-w-6xl px-4 py-2 text-[13px] text-negative sm:px-6">
            Can't reach the RateSniper server. Rates and snipes will update again once it's back.
          </p>
        </div>
      )}

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {view === 'vault' && (
          <Vault
            account={
              <AccountCard
                wallet={wallet}
                balances={balances}
                balancesLoading={balancesLoading}
                balancesError={balancesError}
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
      </main>

      <footer className="mx-auto max-w-6xl px-4 pb-10 text-xs text-faint sm:px-6">
        Stellar testnet. Not real money.
      </footer>
    </div>
  );
}
