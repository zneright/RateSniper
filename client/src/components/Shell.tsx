import type { ReactNode } from 'react';
import type { ApiStatus } from '../hooks/useHealth';
import type { View } from '../hooks/useHashView';
import type { FeedStatus } from '../hooks/useRates';
import type { Wallet } from '../hooks/useWallet';
import { formatRate, formatTime, shortAddress } from '../lib/format';
import { PAIRS } from '../lib/pairs';
import type { RateMap } from '../lib/types';
import { Icon, type IconName } from './Icon';
import { Logo } from './Logo';
import { LanguageSwitcher } from './LanguageSwitcher';
import { ThemeToggle } from './ThemeToggle';
import { t } from '../i18n';
import { Button, Spinner, cx } from './ui';

type AppView = Exclude<View, 'home'>;

const NAV: Array<{ id: AppView; label: string; icon: IconName }> = [
  { id: 'vault', label: 'Home', icon: 'home' },
  { id: 'new', label: 'New snipe', icon: 'plus' },
  { id: 'snipes', label: 'Snipes', icon: 'target' },
  // labels are translated where they render
];

const FEED: Record<FeedStatus, { dot: string; label: string }> = {
  loading: { dot: 'bg-faint', label: 'Connecting to oracle' },
  live: { dot: 'bg-positive', label: 'Reflector oracle · live' },
  stale: { dot: 'bg-warn', label: 'Reflector · some prices cached' },
  offline: { dot: 'bg-negative', label: 'Rates offline' },
};

export function Shell({
  view,
  onNavigate,
  wallet,
  rates,
  feed,
  oracleTime,
  apiStatus,
  watchingCount,
  children,
}: {
  view: AppView;
  onNavigate: (v: View) => void;
  wallet: Wallet;
  rates: RateMap;
  feed: FeedStatus;
  oracleTime: string | null;
  apiStatus: ApiStatus;
  watchingCount: number;
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen lg:pl-64">
      {/* desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col border-r border-line bg-surface lg:flex">
        <div className="flex h-16 items-center gap-2.5 px-6">
          <button onClick={() => onNavigate('home')} aria-label="RateSniper home">
            <Logo />
          </button>
          <span className="text-[12px] text-faint">testnet</span>
          <ThemeToggle className="ml-auto -mr-2" />
        </div>

        <nav className="space-y-1 px-3 pt-2">
          {NAV.map((n) => (
            <NavItem key={n.id} item={n} active={view === n.id} count={n.id === 'snipes' ? watchingCount : 0} onClick={() => onNavigate(n.id)} />
          ))}
        </nav>

        <div className="mt-8 px-6">
          <p className="text-[12px] font-medium text-faint">{t('Markets')}</p>
          <ul className="mt-2 space-y-1">
            {PAIRS.map((p) => {
              const r = rates[p.id];
              return (
                <li key={p.id} className="flex items-baseline justify-between py-1.5 text-[13px]">
                  <span className="text-muted">{p.id}</span>
                  <span className={cx('num font-medium', r && r.source !== 'reflector' ? 'text-faint' : 'text-fg')}>
                    {formatRate(p.id, r?.value)}
                  </span>
                </li>
              );
            })}
          </ul>
          <FeedLine feed={feed} oracleTime={oracleTime} />
        </div>

        <div className="mt-auto border-t border-line p-4">
          <LanguageSwitcher className="-ml-2 mb-3" />
          <WalletBlock wallet={wallet} />
          <ServerLine status={apiStatus} />
        </div>
      </aside>

      {/* phone top bar */}
      <header className="sticky top-0 z-20 border-b border-line bg-surface/90 backdrop-blur lg:hidden">
        <div className="flex h-14 items-center justify-between px-4">
          <button onClick={() => onNavigate('home')} aria-label="RateSniper home">
            <Logo />
          </button>
          <div className="flex items-center gap-1">
            <LanguageSwitcher compact />
            <ThemeToggle />
            <WalletButton wallet={wallet} />
          </div>
        </div>
        <div className="flex gap-5 overflow-x-auto border-t border-line px-4 py-2 text-[12px] [scrollbar-width:none]">
          {PAIRS.map((p) => (
            <span key={p.id} className="flex shrink-0 items-baseline gap-1.5">
              <span className="text-muted">{p.id}</span>
              <span className="num font-medium">{formatRate(p.id, rates[p.id]?.value)}</span>
            </span>
          ))}
          <span className="flex shrink-0 items-center gap-1.5 text-muted">
            <span className={cx('size-1.5 rounded-full', FEED[feed].dot)} />
            {oracleTime ? formatTime(oracleTime) : t(FEED[feed].label)}
          </span>
        </div>
      </header>

      {apiStatus === 'offline' && (
        <div className="border-b border-negative/20 bg-negative/[0.06] px-4 py-2.5 text-[13px] text-negative sm:px-8">
          {t("Can't reach the RateSniper server. Rates and snipes will update again once it's back.")}
        </div>
      )}

      <main className="mx-auto max-w-5xl px-4 pt-6 pb-28 sm:px-8 lg:pt-10 lg:pb-16">
        <div key={view} className="view-in">
          {children}
        </div>
      </main>

      {/* phone tab bar */}
      <nav className="fixed inset-x-0 bottom-0 z-20 flex border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
        {NAV.map((n) => (
          <button
            key={n.id}
            onClick={() => onNavigate(n.id)}
            className={cx('relative flex flex-1 flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium', view === n.id ? 'text-accent' : 'text-faint')}
          >
            <Icon name={n.icon} className="size-[22px]" />
            {t(n.label)}
            {n.id === 'snipes' && watchingCount > 0 && (
              <span className="num absolute top-1.5 left-1/2 ml-2 rounded-full bg-accent px-1.5 text-[10px] leading-4 text-white">{watchingCount}</span>
            )}
          </button>
        ))}
      </nav>
    </div>
  );
}

function NavItem({ item, active, count, onClick }: { item: (typeof NAV)[number]; active: boolean; count: number; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={cx(
        'press flex h-10 w-full items-center gap-3 rounded-xl px-3 text-[14px] font-medium',
        active ? 'bg-raised text-fg' : 'text-muted hover:bg-raised/60 hover:text-fg',
      )}
    >
      <Icon name={item.icon} />
      {t(item.label)}
      {count > 0 && <span className="num ml-auto rounded-full bg-accent px-2 text-[11px] leading-5 text-white">{count}</span>}
    </button>
  );
}

function FeedLine({ feed, oracleTime }: { feed: FeedStatus; oracleTime: string | null }) {
  const f = FEED[feed];
  return (
    <p className="mt-3 flex items-center gap-2 text-[12px] text-muted">
      {feed === 'loading' ? <Spinner className="size-2.5" /> : <span className={cx('size-1.5 rounded-full', f.dot)} />}
      {t(f.label)}
      {oracleTime && <span className="num ml-auto text-faint">{formatTime(oracleTime)}</span>}
    </p>
  );
}

function ServerLine({ status }: { status: ApiStatus }) {
  if (status === 'online') return null;
  return (
    <p className="mt-3 flex items-center gap-2 text-[12px] text-muted">
      <span className={cx('size-1.5 rounded-full', status === 'offline' ? 'bg-negative' : 'bg-faint')} />
      {status === 'offline' ? t('Server offline') : t('Checking server')}
    </p>
  );
}

function WalletBlock({ wallet }: { wallet: Wallet }) {
  if (wallet.address) {
    return (
      <div className="flex items-center gap-3">
        <span className="flex size-9 items-center justify-center rounded-full bg-raised text-muted">
          <Icon name="wallet" className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium">{wallet.user?.email ?? t('Your wallet')}</p>
          <p className="font-mono text-[12px] text-muted" title={wallet.address}>
            {shortAddress(wallet.address)}
          </p>
        </div>
        <button onClick={wallet.signOut} className="text-[12px] text-muted hover:text-fg">
          {t('Sign out')}
        </button>
      </div>
    );
  }
  return (
    <div>
      <p className="text-[13px] text-muted">{t('Sign in to fund snipes from your own wallet.')}</p>
      <div className="mt-3">
        <WalletButton wallet={wallet} full />
      </div>
    </div>
  );
}

function WalletButton({ wallet, full }: { wallet: Wallet; full?: boolean }) {
  const width = full ? 'w-full' : '';
  if (!wallet.configured) {
    return (
      <Button size="sm" variant="primary" disabled className={width} title="Set VITE_CAVOS_APP_ID in client/.env">
        {t('Sign in')}
      </Button>
    );
  }
  if (wallet.address) {
    return (
      <button onClick={wallet.signOut} className="flex items-center gap-2 rounded-full bg-raised px-3 py-1.5 font-mono text-[12px]" title={t('Sign out')}>
        <span className="size-1.5 rounded-full bg-positive" />
        {shortAddress(wallet.address)}
      </button>
    );
  }
  if (wallet.connecting) {
    return (
      <span className="inline-flex h-8 items-center gap-2 px-2 text-xs text-muted">
        <Spinner /> {t('Connecting')}
      </span>
    );
  }
  return (
    <Button size="sm" variant="primary" className={width} onClick={wallet.signIn}>
      {t('Sign in')}
    </Button>
  );
}
