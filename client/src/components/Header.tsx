import type { ApiStatus } from '../hooks/useHealth';
import type { View } from '../hooks/useHashView';
import type { Wallet } from '../hooks/useWallet';
import { shortAddress } from '../lib/format';
import { Button, Spinner, cx } from './ui';

const NAV: Array<{ id: View; label: string }> = [
  { id: 'vault', label: 'Vault' },
  { id: 'new', label: 'New snipe' },
  { id: 'snipes', label: 'Snipes' },
];

const API_DOT: Record<ApiStatus, string> = {
  checking: 'bg-faint',
  online: 'bg-positive',
  offline: 'bg-negative',
};

function WalletButton({ wallet }: { wallet: Wallet }) {
  if (!wallet.configured) {
    return (
      <Button size="sm" variant="primary" disabled title="Set VITE_CAVOS_APP_ID in client/.env">
        Sign in
      </Button>
    );
  }

  if (wallet.address) {
    return (
      <div className="flex items-center gap-1">
        <span
          className="hidden h-8 items-center gap-2 rounded-md border border-line-strong bg-raised px-2.5 font-mono text-xs sm:inline-flex"
          title={wallet.address}
        >
          <span className="size-1.5 rounded-full bg-positive" />
          {shortAddress(wallet.address)}
        </span>
        <Button size="sm" variant="ghost" onClick={wallet.signOut}>
          Sign out
        </Button>
      </div>
    );
  }

  if (wallet.connecting) {
    return (
      <span className="inline-flex h-8 items-center gap-2 px-2 text-xs text-muted">
        <Spinner /> Connecting
      </span>
    );
  }

  return (
    <Button size="sm" variant="primary" onClick={wallet.signIn}>
      Sign in
    </Button>
  );
}

export function Header({
  view,
  onNavigate,
  apiStatus,
  watchingCount,
  wallet,
}: {
  view: View;
  onNavigate: (v: View) => void;
  apiStatus: ApiStatus;
  watchingCount: number;
  wallet: Wallet;
}) {
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-bg/90 backdrop-blur supports-[backdrop-filter]:bg-bg/75">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4 sm:px-6">
        <button onClick={() => onNavigate('vault')} className="flex items-center gap-2.5">
          <img src="/favicon.svg" alt="" className="size-6" />
          <span className="text-[15px] font-semibold tracking-tight">RateSniper</span>
        </button>

        <nav className="hidden items-center gap-1 sm:flex">
          {NAV.map((n) => (
            <button
              key={n.id}
              onClick={() => onNavigate(n.id)}
              className={cx(
                'relative h-14 px-3 text-sm transition-colors',
                view === n.id ? 'text-fg' : 'text-muted hover:text-fg',
              )}
            >
              {n.label}
              {n.id === 'snipes' && watchingCount > 0 && (
                <span className="num ml-1.5 rounded bg-raised px-1.5 py-px text-[11px] text-muted">{watchingCount}</span>
              )}
              {view === n.id && <span className="absolute inset-x-3 -bottom-px h-px bg-fg" />}
            </button>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-3">
          <span
            className="hidden items-center gap-1.5 text-xs text-muted md:inline-flex"
            title={apiStatus === 'offline' ? 'Cannot reach the RateSniper server' : 'RateSniper server'}
          >
            <span className={cx('size-1.5 rounded-full', API_DOT[apiStatus])} />
            {apiStatus === 'offline' ? 'Server offline' : 'Server'}
          </span>
          <span className="rounded border border-line-strong px-1.5 py-0.5 font-mono text-[11px] text-muted">TESTNET</span>
          <WalletButton wallet={wallet} />
        </div>
      </div>

      <nav className="flex border-t border-line sm:hidden">
        {NAV.map((n) => (
          <button
            key={n.id}
            onClick={() => onNavigate(n.id)}
            className={cx('flex-1 py-2.5 text-[13px]', view === n.id ? 'text-fg' : 'text-muted')}
          >
            {n.label}
          </button>
        ))}
      </nav>
    </header>
  );
}
