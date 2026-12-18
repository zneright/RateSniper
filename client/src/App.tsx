import { TelegramAlerts } from './components/TelegramAlerts';
import { AccountCard } from './components/AccountCard';
import { Loading } from './components/Loading';
import { SignInDialog } from './components/SignInDialog';
import { Welcome } from './components/Welcome';
import { Shell } from './components/Shell';
import { useBalances } from './hooks/useBalances';
import { isInfo, receiptId, useHashView, type View } from './hooks/useHashView';
import { useHealth } from './hooks/useHealth';
import { useProfile } from './hooks/useProfile';
import { useRates } from './hooks/useRates';
import { useSession } from './hooks/useSession';
import { useSnipes } from './hooks/useSnipes';
import { useWallet, type LoggedInWallet } from './hooks/useWallet';
import { t, useLang } from './i18n';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { CreateSnipe } from './views/CreateSnipe';
import { Profile } from './views/Profile';
import { Snipes } from './views/Snipes';
import { Vault } from './views/Vault';

const Landing = lazy(() => import('./landing/Landing'));
const Receipt = lazy(() => import('./views/Receipt'));
const Info = lazy(() => import('./views/Info'));

export default function App() {
  const [view, go] = useHashView();
  useLang(); // re-render everything when the language changes
  if (view === 'receipt') {
    return (
      <Suspense fallback={<Loading />}>
        <Receipt id={receiptId() ?? ''} onOpenApp={() => go('home')} />
      </Suspense>
    );
  }
  if (isInfo(view)) {
    return (
      <Suspense fallback={<Loading />}>
        <Info page={view} onOpenApp={() => go('home')} />
      </Suspense>
    );
  }
  return <Site view={view} go={go} />;
}

type AppView = Exclude<View, 'home' | 'receipt' | 'faq' | 'privacy' | 'terms'>;

// The landing page, with the login window floating over it. The dashboard is only ever
// rendered for someone who is logged in, whatever address they typed.
function Site({ view, go }: { view: AppView | 'home'; go: (v: View) => void }) {
  const wallet = useWallet();
  const { address, connecting } = wallet;
  // where to go once the login they just started is done
  const [next, setNext] = useState<AppView | null>(null);
  const loggingOut = useRef(false);

  const enter = (to: AppView) => {
    if (address) return go(to);
    setNext(to);
    wallet.signIn(to);
  };

  useEffect(() => {
    if (!address || !next) return;
    setNext(null);
    go(next);
  }, [address, next, go]);

  // opened a dashboard link while logged out: same landing page, login window open
  const locked = view !== 'home' && !address && !connecting;
  const openLogin = useRef(wallet.signIn);
  openLogin.current = wallet.signIn;
  useEffect(() => {
    if (view === 'home') loggingOut.current = false;
    if (locked && !loggingOut.current) openLogin.current(view);
  }, [locked, view]);

  if (address && view !== 'home') {
    const signOut = () => {
      loggingOut.current = true;
      go('home');
      return wallet.signOut();
    };
    return <Dashboard view={view} go={go} wallet={{ ...wallet, address, signOut }} />;
  }
  if (!address && connecting && (view !== 'home' || (next && wallet.isAuthenticated))) return <Loading />;
  return (
    <Suspense fallback={<Loading />}>
      <Landing loggedIn={Boolean(address)} onLogin={() => enter('vault')} onSnipe={() => enter('new')} />
      <SignInDialog
        wallet={wallet}
        onDismiss={() => {
          setNext(null);
          if (view !== 'home') go('home');
        }}
      />
    </Suspense>
  );
}

// its hooks (balance, snipes, polling) only run for a logged-in wallet
function Dashboard({ view, go, wallet }: { view: AppView; go: (v: View) => void; wallet: LoggedInWallet }) {
  useEffect(() => {
    document.title = 'RateSniper';
  }, []);
  const { status: apiStatus, health } = useHealth();
  const { rates, status: feedStatus, oracleTime } = useRates();
  const { balances, loading: balancesLoading, error: balancesError, refresh } = useBalances(wallet.address);
  // a signed-in wallet proves it holds its key before the server shows or changes its snipes
  const session = useSession(wallet.address, wallet.signXdr, wallet.walletReady && !wallet.connecting && !wallet.needsDeviceApproval);
  const gate = useMemo(
    () => ({
      ready: session.ready,
      message:
        session.state === 'blocked'
          ? t("This browser can't sign for your wallet, so your snipes stay private here. Open RateSniper in the browser you first signed in with.")
          : session.state === 'error'
            ? t("Couldn't confirm this wallet is yours. {why}", { why: t(session.error ?? '') }).trim()
            : null,
      retry: session.retry,
    }),
    [session.ready, session.state, session.error, session.retry],
  );
  const profile = useProfile(wallet.address, session.ready, wallet.approve);
  // the first login: details, then the ID check, which can be skipped
  const [verifying, setVerifying] = useState(false);
  const welcome = profile.account && !profile.account.profile ? 'details' : verifying ? 'id' : null;
  const snipeState = useSnipes(wallet.address, wallet.signDeposit, gate, profile.approve, wallet.takeBack);
  const { snipes, create, simulate, cancel, takeBack, fund, edit, nextMonth, pending } = snipeState;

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
        {welcome && <Welcome step={welcome} state={profile} onSaved={() => setVerifying(Boolean(health?.payout.local))} onDone={() => setVerifying(false)} onSignOut={() => void wallet.signOut()} />}
        {view === 'profile' && <Profile state={profile} wallet={wallet} qrPayouts={Boolean(health?.payout.local)} />}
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
            qrPayouts={Boolean(health?.payout.local)}
            cantSign={wallet.needsDeviceApproval}
            profile={profile}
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
            demoMode={health?.demo !== false}
            payoutProvider={health?.payout.provider}
            onSimulate={simulate}
            onCancel={cancel}
            onTakeBack={takeBack}
            owner={wallet.address}
            withdraw={wallet.takeBack}
            onFund={fund}
            onNewSnipe={() => go('new')}
          />
        )}
    </Shell>
  );
}
