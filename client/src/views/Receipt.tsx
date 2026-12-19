import { useEffect, useState, type ReactNode } from 'react';
import { CopyButton } from '../components/CopyButton';
import { Icon } from '../components/Icon';
import { Loading } from '../components/Loading';
import { Logo } from '../components/Logo';
import { ThemeToggle } from '../components/ThemeToggle';
import { Button } from '../components/ui';
import { getReceipt, type PublicReceipt } from '../lib/api';
import { formatAmount, formatRate } from '../lib/format';
import { PAIR_BY_ID } from '../lib/pairs';
import type { LocalPayout, Pair } from '../lib/types';
import { getLang, t } from '../i18n';

const WHY = { target: 'Target rate reached', deadline: 'Send-by date reached', 'stop-loss': 'Stop-loss reached' } as const;
const RAIL = { fystack: 'Fystack MPC wallet', 'stellar-testnet': 'Testnet treasury' } as const;

function when(iso?: string) {
  return iso
    ? new Date(iso).toLocaleString(getLang() === 'fil' ? 'fil-PH' : getLang(), { month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
    : '';
}

// Anyone with the link can open this: a paid snipe, with the recipient masked.
export default function Receipt({ id, onOpenApp }: { id: string; onOpenApp: () => void }) {
  const [r, setR] = useState<PublicReceipt | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = t('RateSniper receipt');
    getReceipt(id)
      .then(setR)
      .catch((err) => setError(err instanceof Error ? err.message : t('Could not load this receipt')));
  }, [id]);

  // opened before the family was paid: keep looking until they are
  const paying = r?.local?.status === 'PAYING' || r?.local?.status === 'PROCESSING';
  useEffect(() => {
    if (!paying) return;
    const timer = window.setInterval(() => getReceipt(id).then(setR, () => undefined), 4_000);
    return () => window.clearInterval(timer);
  }, [id, paying]);

  const url = window.location.href;

  if (!r && !error) return <Loading label={t('Loading receipt')} />;

  return (
    <div className="min-h-screen bg-bg text-fg">
      <header className="mx-auto flex max-w-xl items-center justify-between px-5 py-5">
        <button type="button" onClick={onOpenApp} aria-label={t('Open RateSniper')}>
          <Logo />
        </button>
        <ThemeToggle />
      </header>

      <main className="mx-auto max-w-xl px-5 pb-16">
        {error ? (
          <div className="rounded-2xl border border-line bg-surface px-6 py-14 text-center">
            <p className="text-[15px] font-medium">{t('Receipt not found')}</p>
            <p className="mx-auto mt-1 max-w-sm text-[13px] text-muted">{t(error)}</p>
            <Button size="sm" className="mt-5" onClick={onOpenApp}>
              {t('Open RateSniper')}
            </Button>
          </div>
        ) : (
          r && <ReceiptCard r={r} url={url} onOpenApp={onOpenApp} />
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
  const message = t(r.recipient.name ? 'Hi {name}! I sent you {amount} ({usd} USD at {rate}). Receipt: {url}' : 'Hi! I sent you {amount} ({usd} USD at {rate}). Receipt: {url}', {
    name: r.recipient.name ?? '',
    amount: headline,
    usd: formatAmount(r.amount),
    rate: formatRate(r.pair, r.executedRate),
    url,
  });

  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: t('RateSniper receipt'), text: message, url });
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
            <Icon name="check" className="size-3.5" /> {t('Paid')}
          </span>
          <p className="num mt-4 text-[40px] leading-none font-semibold tracking-tight">{headline}</p>
          <p className="mt-2 text-[14px] text-muted">{t('to {name}', { name: to })}</p>
          {r.sender && <p className="mt-0.5 text-[14px] text-muted">{t('from {name}', { name: r.sender })}</p>}
          <p className="mt-1 text-[12px] text-faint">{when(r.executedAt)}</p>
        </div>

        <dl className="space-y-3 px-6 py-5 text-[14px]">
          <Row label="Sent">{formatAmount(r.amount)} USDC</Row>
          <Row label="Rate">
            {r.pair} {formatRate(r.pair, r.executedRate)}
          </Row>
          <Row label="Why it sent">{t(WHY[r.triggerReason])}</Row>
          {saved !== undefined && Math.abs(saved) >= 0.01 && (
            <Row label="vs. when it was set">
              <span className={saved >= 0 ? 'text-positive' : 'text-negative'}>
                {saved >= 0 ? '+' : '−'}
                {info.prefix}
                {formatAmount(Math.abs(saved))}
              </span>
            </Row>
          )}
          {r.month && <Row label="Plan">{t('Month {m}', { m: r.month })}</Row>}
        </dl>

        <MoneyPath r={r} />

        <div className="flex flex-wrap items-center justify-center gap-2 border-t border-line px-6 py-4">
          {'share' in navigator && (
            <Button size="sm" variant="primary" onClick={share}>
              {t('Share')}
            </Button>
          )}
          <CopyButton value={url} label={t('Copy link')} />
        </div>
      </section>

      <section className="rounded-2xl border border-line bg-surface px-5 py-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[13px] font-medium">{t('Message for your family')}</p>
          <CopyButton value={message} />
        </div>
        <p className="mt-2 rounded-xl bg-raised px-3.5 py-3 text-[13px] leading-relaxed text-muted">{message}</p>
      </section>

      <p className="px-2 text-center text-[12px] leading-relaxed text-faint">
        {t('Testnet funds, no real money moved.')}{' '}
        <button type="button" onClick={onOpenApp} className="text-accent hover:underline">
          {t('Try RateSniper')}
        </button>
      </p>
    </div>
  );
}

function clock(iso: string) {
  return new Date(iso).toLocaleTimeString(getLang() === 'fil' ? 'fil-PH' : getLang(), { hour: 'numeric', minute: '2-digit', second: '2-digit' });
}

function took(from?: string, to?: string) {
  if (!from || !to) return undefined;
  const s = Math.round((Date.parse(to) - Date.parse(from)) / 1000);
  if (!(s >= 0)) return undefined;
  return s < 90 ? t('{n} seconds', { n: s }) : t('{n} minutes', { n: Math.round(s / 60) });
}

// Every step the money took after the rate was reached, each one a Stellar transaction anyone can open.
function MoneyPath({ r }: { r: PublicReceipt }) {
  const l = r.local;
  const done = !l || l.status === 'COMPLETED';
  const total = done ? took(r.triggeredAt, l ? l.doneAt : r.executedAt) : undefined;
  const fystack = r.payout.provider === 'fystack';
  return (
    <section className="border-t border-line px-6 py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-[14px] font-semibold tracking-tight">{t('How the money moved')}</h2>
        {total && <p className="text-[12px] text-positive">{t('Done {time} after the rate was reached', { time: total })}</p>}
      </div>
      <ol className="mt-4">
        <Step at={r.triggeredAt} title={r.demo ? 'Sent with the demo button' : WHY[r.triggerReason]}>
          {r.pair} {formatRate(r.pair, r.executedRate)}
        </Step>
        {r.release && (
          <Step at={r.release.at} title="Escrow released" link={r.release}>
            {t(fystack ? 'Our escrow contract handed the deposit to Fystack.' : 'Our escrow contract handed the deposit to the payout wallet.')}
          </Step>
        )}
        <Step at={r.executedAt} title={fystack ? 'Fystack sent the payout' : 'Payout sent'} link={r.payout} last={!l}>
          {t('{amount} on Stellar testnet', { amount: `${formatAmount(Number(r.payout.amount), 2)} ${r.payout.asset}` })} · {t(RAIL[r.payout.provider])}
        </Step>
        {l && <GaianStep local={l} pair={r.pair} />}
      </ol>
    </section>
  );
}

function GaianStep({ local: l, pair }: { local: LocalPayout; pair: Pair }) {
  const info = PAIR_BY_ID[pair];
  const done = l.status === 'COMPLETED';
  const title = done ? 'Gaian paid the family' : l.status === 'FAILED' ? 'Local payout simulated' : 'Gaian is paying the family';
  const extra = done
    ? [
        l.rate ? `${t("Gaian's rate")} ${info.prefix}${formatRate(pair, l.rate)}` : '',
        l.feeUsd !== undefined ? `${t("Gaian's fee, covered by us")} $${formatAmount(l.feeUsd)}` : '',
        l.orderId ? `${t('Gaian order')} ${l.orderId.slice(0, 8)}` : '',
      ].filter(Boolean)
    : [];
  return (
    <Step
      at={done ? l.doneAt : undefined}
      title={title}
      link={l.explorerUrl && l.txHash ? { explorerUrl: l.explorerUrl, txHash: l.txHash } : undefined}
      last
      pending={!done}
    >
      {done && l.amount !== undefined && (
        <>
          {info.prefix}
          {formatAmount(l.amount)} {t('in their own currency (Gaian sandbox)')}
        </>
      )}
      {extra.length > 0 && <span className="mt-0.5 block">{extra.join(' · ')}</span>}
      {!done && l.status !== 'FAILED' && t('On its way')}
    </Step>
  );
}

function Step({
  at,
  title,
  link,
  last,
  pending,
  children,
}: {
  at?: string;
  title: string;
  link?: { explorerUrl?: string; txHash?: string };
  last?: boolean;
  pending?: boolean;
  children?: ReactNode;
}) {
  return (
    <li className="relative flex gap-3 pb-4 last:pb-0">
      {!last && <span aria-hidden className="absolute top-4 bottom-0 left-[5px] w-px bg-line-strong" />}
      <span
        aria-hidden
        className={`relative mt-1.5 size-[11px] shrink-0 rounded-full border-2 ${pending ? 'border-line-strong bg-surface' : 'border-positive bg-positive'}`}
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-[14px] font-medium">{t(title)}</p>
          {at && <p className="num shrink-0 text-[12px] text-faint">{clock(at)}</p>}
        </div>
        {children && <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{children}</p>}
        {link?.explorerUrl && (
          <a href={link.explorerUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-[12px] text-accent hover:underline">
            <span className="font-mono">{link.txHash?.slice(0, 10)}…</span>
            <Icon name="external" className="size-3.5" />
          </a>
        )}
      </div>
    </li>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-muted">{t(label)}</dt>
      <dd className="num text-right font-medium">{children}</dd>
    </div>
  );
}
