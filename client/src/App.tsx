import { Header } from './components/Header';
import { RateStrip } from './components/RateStrip';
import { useHashView } from './hooks/useHashView';
import { useHealth } from './hooks/useHealth';
import { useRates } from './hooks/useRates';
import { useSnipes } from './hooks/useSnipes';
import { CreateSnipe } from './views/CreateSnipe';
import { Snipes } from './views/Snipes';
import { Vault } from './views/Vault';

export default function App() {
  const [view, go] = useHashView();
  const { status: apiStatus } = useHealth();
  const { rates, source, updatedAt } = useRates();
  const { snipes, create, simulate, pending } = useSnipes('local');

  const watchingCount = snipes.filter((s) => s.status === 'WATCHING').length;

  return (
    <div className="min-h-screen">
      <Header view={view} onNavigate={go} apiStatus={apiStatus} watchingCount={watchingCount} />
      <RateStrip rates={rates} source={source} updatedAt={updatedAt} />

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {view === 'vault' && <Vault rates={rates} snipes={snipes} onNewSnipe={() => go('new')} />}
        {view === 'new' && (
          <CreateSnipe
            rates={rates}
            onCreate={async (draft) => {
              await create(draft);
              go('snipes');
            }}
          />
        )}
        {view === 'snipes' && (
          <Snipes snipes={snipes} pending={pending} onSimulate={simulate} onNewSnipe={() => go('new')} />
        )}
      </main>

      <footer className="mx-auto max-w-6xl px-4 pb-10 text-xs text-faint sm:px-6">
        Stellar testnet. Not real money.
      </footer>
    </div>
  );
}
