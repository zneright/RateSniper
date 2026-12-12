import { useEffect, useState, type ReactNode } from 'react';
import { CopyButton } from '../components/CopyButton';
import { Icon } from '../components/Icon';
import { Logo, LogoLoader } from '../components/Logo';
import { ThemeToggle } from '../components/ThemeToggle';
import { Button } from '../components/ui';
import { getReceipt, type PublicReceipt } from '../lib/api';
import { formatAmount, formatRate } from '../lib/format';
import { PAIR_BY_ID } from '../lib/pairs';

const WHY = { target: 'Target rate reached', deadline: 'Send-by date reached', 'stop-loss': 'Stop-loss reached' } as const;
const RAIL = { fystack: 'Fystack MPC wallet', 'stellar-testnet': 'Testnet treasury' } as const;

function when(iso?: string) {
  return iso
    ? new Date(iso).toLocaleString('en-US', { month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
    : '';
}

// Anyone with the link can open this: a paid snipe, with the recipient masked.
export default function Receipt({ id, onOpenApp }: { id: string; onOpenApp: () => void }) {
  const [r, setR] = useState<PublicReceipt | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'RateSniper receipt';
    getReceipt(id)
      .then(setR)
      .catch((err) => setError(err instanceof Error ? err.message : 'Could not load this receipt'));
  }, [id]);

  const url = window.location.href;

  return (
    <div className="min-h-screen bg-bg text-fg">
      <header className="mx-auto flex max-w-xl items-center justify-between px-5 py-5">
        <button type="button" onClick={onOpenApp} aria-label="Open RateSniper">
          <Logo />
        </button>
        <ThemeToggle />
      </header>

      <main className="mx-auto max-w-xl px-5 pb-16">
        {error ? (
          <div className="rounded-2xl border border-line bg-surface px-6 py-14 text-center">
            <p className="text-[15px] font-medium">Receipt not found</p>
            <p className="mx-auto mt-1 max-w-sm text-[13px] text-muted">{error}</p>
            <Button size="sm" className="mt-5" onClick={onOpenApp}>
              Open RateSniper
            </Button>
          </div>
        ) : !r ? (
          <div className="grid place-items-center py-24">
            <LogoLoader label="Loading receipt" />
          </div>
        ) : (
          <ReceiptCard r={r} url={url} onOpenApp={onOpenApp} />
        )}
      </main>
    </div>
  );
}

function ReceiptCard({ r, url, onOpenApp }: { r: PublicReceipt; url: string; onOpenApp: () => void }) {
  const info = PAIR_BY_ID[r.pair];
  const local = info.base === 'USD' && r.executedRate ? r.amount * r.executedRate : undefined;
  const headline = local !== undefined ? `${info.prefix}${formatAmount(local)}` : `${formatAmount(Number(r.payout.amount))} ${r.payout.asset}`;
  const saved =
    info.base === 'USD' && r.createdRate && r.executedRate ? r.amount * (r.executedRate - r.createdRate) : undefined;
  const to = r.recipient.name ? `${r.recipient.name} · ${r.recipient.label}` : r.recipient.label;
  const message =
    `Hi${r.recipient.name ? ` ${r.recipient.name}` : ''}! I sent you ${headline} ` +
    `(${formatAmount(r.amount)} USD at ${formatRate(r.pair, r.executedRate)}). Receipt: ${url}`;

  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'RateSniper receipt', text: message, url });
      } catch {
        // closing the share sheet isn't an error worth showing
      }
    }
  };

  return (
    <div className="view-in space-y-4">
      <section className="overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_1px_2px_rgba(12,35,64,0.06)]">
        <div className="border-b border-dashed border-line-strong px-6 pt-7 pb-6 text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-positive/12 px-3 py-1 text-[12px] font-medium text-positive">
            <Icon name="check" className="size-3.5" /> Paid
          </span>
          <p className="num mt-4 text-[40px] leading-none font-semibold tracking-tight">{headline}</p>
          <p className="mt-2 text-[14px] text-muted">to {to}</p>
          <p className="mt-1 text-[12px] text-faint">{when(r.executedAt)}</p>
        </div>

        <dl className="space-y-3 px-6 py-5 text-[14px]">
          <Row label="Sent">{formatAmount(r.amount)} USDC</Row>
          <Row label="Rate">
            {r.pair} {formatRate(r.pair, r.executedRate)}
          </Row>
          <Row label="Why it sent">{WHY[r.triggerReason]}</Row>
          {saved !== undefined && Math.abs(saved) >= 0.01 && (
            <Row label="vs. when it was set">
              <span className={saved >= 0 ? 'text-positive' : 'text-negative'}>
                {saved >= 0 ? '+' : '−'}
                {info.prefix}
                {formatAmount(Math.abs(saved))}
              </span>
            </Row>
          )}
          {r.month && <Row label="Plan">Month {r.month}</Row>}
          <Row label="Settled">
            {formatAmount(Number(r.payout.amount), 2)} {r.payout.asset} on Stellar testnet
          </Row>
          <Row label="Paid through">{RAIL[r.payout.provider]}</Row>
          {r.payout.explorerUrl && (
            <Row label="Transaction">
              <a href={r.payout.explorerUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline">
                <span className="font-mono text-[12px]">{r.payout.txHash?.slice(0, 10)}…</span>
                <Icon name="external" className="size-3.5" />
              </a>
            </Row>
          )}
        </dl>

        <div className="flex flex-wrap items-center justify-center gap-2 border-t border-line px-6 py-4">
          {'share' in navigator && (
            <Button size="sm" variant="primary" onClick={share}>
              Share
            </Button>
          )}
          <CopyButton value={url} label="Copy link" />
        </div>
      </section>

      <section className="rounded-2xl border border-line bg-surface px-5 py-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[13px] font-medium">Message for your family</p>
          <CopyButton value={message} />
        </div>
        <p className="mt-2 rounded-xl bg-raised px-3.5 py-3 text-[13px] leading-relaxed text-muted">{message}</p>
      </section>

      <p className="px-2 text-center text-[12px] leading-relaxed text-faint">
        {r.demo ? 'A demo payout on Stellar testnet. ' : ''}
        Testnet funds, no real money moved.{' '}
        <button type="button" onClick={onOpenApp} className="text-accent hover:underline">
          Try RateSniper
        </button>
      </p>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-muted">{label}</dt>
      <dd className="num text-right font-medium">{children}</dd>
    </div>
  );
}
