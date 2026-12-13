import { type ReactNode } from 'react';
import { getLang, t } from '../i18n';
import type { SnipeEdit } from '../lib/api';
import {
  REASON_LABEL,
  describeRecipient,
  formatAmount,
  formatDateTime,
  formatLocal,
  formatPct,
  formatRate,
  formatSavings,
  localPending,
  savingsOf,
  timeAgo,
} from '../lib/format';
import { reachOf, reachShort } from '../lib/reach';
import type { PayoutReceipt, PricePoint, Snipe } from '../lib/types';
import { EditSnipe } from './EditSnipe';
import { EscrowLine } from './Escrow';
import { Icon } from './Icon';
import { Button, Spinner, StatusBadge, cx } from './ui';

export const PROVIDER_LABEL = {
  fystack: 'Fystack MPC',
  'stellar-testnet': 'Testnet treasury',
} as const;

export const isLive = (s: Snipe) => s.status === 'AWAITING_DEPOSIT' || s.status === 'WATCHING' || s.status === 'EXECUTING';

const xlm = (amount: string) => `${Number(amount).toLocaleString('en-US', { maximumFractionDigits: 2 })} XLM`;

const monthLabel = (s: Snipe, months?: number) => (months ? t('Month {m} of {n}', { m: s.month!, n: months }) : t('Month {m}', { m: s.month! }));

// A snipe that is still running: its numbers, how close it is, and what you can do with it.
export function LiveSnipe({
  snipe: s,
  months,
  rate,
  week,
  pending,
  editing,
  onEditToggle,
  onEdit,
  onFund,
  onSimulate,
  onCancel,
  onTakeBack,
}: {
  snipe: Snipe;
  months?: number; // how many its plan has
  rate?: number;
  week?: PricePoint[];
  pending: string | null;
  editing: boolean;
  onEditToggle: () => void;
  onEdit: (patch: SnipeEdit) => Promise<void>;
  onFund: () => void;
  onSimulate?: () => void; // demo only
  onCancel: () => void;
  onTakeBack: (id: string) => Promise<void>;
}) {
  const busy = pending === s.id;
  const locked = pending !== null;
  const canChange = s.status !== 'EXECUTING';

  return (
    <li className="px-5 py-5">
      <div className="flex items-start gap-4">
        <Currency snipe={s} />
        <Who snipe={s} months={months} />
        <div className="shrink-0 text-right">
          <StatusBadge status={s.status} />
          <p className="num mt-0.5 text-[12px] text-faint">
            {formatDateTime(s.createdAt)}
            {s.editedAt && ` · ${t('edited')}`}
          </p>
        </div>
      </div>

      <div className="mt-4 rounded-xl bg-raised/60 px-4 py-3.5">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
          <Fact label="Rate now">{formatRate(s.pair, rate)}</Fact>
          <Fact label="Target">{formatRate(s.pair, s.targetRate)}</Fact>
          {s.floorRate !== undefined && <Fact label="Stop-loss">{formatRate(s.pair, s.floorRate)}</Fact>}
          {s.sendBy && <Fact label="Send by">{shortDate(s.sendBy)}</Fact>}
        </dl>
        {s.status === 'WATCHING' && <Progress snipe={s} rate={rate} week={week} />}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted">
          <LiveNote snipe={s} busy={busy} />
          {!s.planId && <EscrowLine snipe={s} disabled={locked} onTakeBack={onTakeBack} />}
        </div>
        {canChange && (
          <div className="flex gap-2 max-sm:w-full">
            {s.status === 'AWAITING_DEPOSIT' ? (
              <Button size="sm" variant="primary" className="max-sm:flex-1" loading={busy} disabled={locked} onClick={onFund}>
                {t('Deposit')}
              </Button>
            ) : (
              onSimulate && (
                <Button size="sm" className="max-sm:flex-1" loading={busy} disabled={locked} onClick={onSimulate}>
                  {t('Simulate')}
                </Button>
              )
            )}
            <Button size="sm" className="max-sm:flex-1" disabled={locked} aria-expanded={editing} onClick={onEditToggle}>
              {t('Edit')}
            </Button>
            <Button size="sm" variant="ghost" className="max-sm:flex-1" disabled={locked} onClick={onCancel}>
              {t('Cancel')}
            </Button>
          </div>
        )}
      </div>

      {editing && canChange && <EditSnipe snipe={s} rate={rate} onSave={onEdit} onClose={onEditToggle} />}
    </li>
  );
}

// A finished snipe: one line, with the rest behind a click.
export function PastSnipe({ snipe: s, months, open, onToggle }: { snipe: Snipe; months?: number; open: boolean; onToggle: () => void }) {
  const ended = s.executedAt ?? s.cancelledAt ?? s.createdAt;
  const note = attention(s);
  return (
    <li>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={`past-${s.id}`}
        className="flex w-full cursor-pointer items-center gap-4 px-5 py-4 text-left transition-colors hover:bg-raised/40 focus-visible:bg-raised/60 focus-visible:outline-none"
      >
        <Currency snipe={s} />
        <Who snipe={s} months={months} note={note} />
        <span className="shrink-0 text-right">
          <StatusBadge status={s.status} />
          <span className="num mt-0.5 block text-[12px] text-faint">{timeAgo(ended)}</span>
        </span>
        <svg viewBox="0 0 16 16" aria-hidden className={cx('size-4 shrink-0 text-faint transition-transform', open && 'rotate-180')}>
          <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>

      {open && (
        <div id={`past-${s.id}`} className="view-in px-5 pb-5 sm:pl-[76px]">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-xl bg-raised/60 px-4 py-3.5 sm:grid-cols-4">
            <Fact label="Target">{formatRate(s.pair, s.targetRate)}</Fact>
            {s.executedRate !== undefined && (
              <Fact label={s.kind === 'alert' ? 'Went off at' : 'Sent at'}>{formatRate(s.pair, s.executedRate)}</Fact>
            )}
            {s.status === 'EXECUTED' && s.triggerReason && (
              <Fact label="Why it sent">
                {t(REASON_LABEL[s.triggerReason])}
                {s.triggeredBy === 'demo' && <span className="font-normal text-faint"> · {t('demo')}</span>}
              </Fact>
            )}
            {s.payout && s.payout.amount !== '—' && <Fact label="Sent">{xlm(s.payout.amount)}</Fact>}
            {s.status !== 'EXECUTED' && <Fact label="Created">{formatDateTime(s.createdAt)}</Fact>}
          </dl>

          <div className="mt-3 space-y-1.5 text-[13px] text-muted">
            {s.local?.status === 'COMPLETED' && <LocalLine snipe={s} />}
            {s.error && <p className={s.status === 'FAILED' ? 'text-negative' : undefined}>{t(s.error)}</p>}
            {s.payout?.note && <p className="text-faint">{s.payout.note}</p>}
            <Links snipe={s} />
          </div>
        </div>
      )}
    </li>
  );
}

function Currency({ snipe: s }: { snipe: Snipe }) {
  return (
    <span className="hidden size-10 shrink-0 items-center justify-center rounded-full bg-raised text-[12px] font-semibold text-muted sm:flex">
      {s.kind === 'alert' ? <Icon name="bell" className="size-4 text-accent" /> : s.pair.split('/')[1]}
    </span>
  );
}

// what the snipe is, the same on every row
function Who({ snipe: s, months, note }: { snipe: Snipe; months?: number; note?: ReactNode }) {
  return (
    <span className="block min-w-0 flex-1">
      <span className="num block text-[16px] font-semibold tracking-tight">
        {s.kind === 'alert' ? (
          t('Rate alert')
        ) : (
          <>
            {formatAmount(s.amount)} <span className="text-[13px] font-medium text-muted">USDC</span>
          </>
        )}
      </span>
      <span className="mt-0.5 block text-[13px] text-muted">
        {s.kind !== 'alert' && (
          <>
            {t('to')}{' '}
            <span className={s.recipient.kind === 'stellar' ? 'font-mono text-[12px] text-fg' : 'text-fg'}>{describeRecipient(s.recipient)}</span>
            {' · '}
          </>
        )}
        <span className="whitespace-nowrap">{s.pair}</span>
        {s.month && <span className="whitespace-nowrap"> · {monthLabel(s, months)}</span>}
      </span>
      {note && <span className="mt-1 block text-[12px]">{note}</span>}
    </span>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] text-muted">{t(label)}</dt>
      <dd className="num mt-0.5 text-[14px] font-medium">{children}</dd>
    </div>
  );
}

const shortDate = (iso: string) =>
  new Date(iso).toLocaleString(getLang() === 'fil' ? 'fil-PH' : getLang(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// How far the rate has travelled from where it was when the snipe was set to the target.
function Progress({ snipe: s, rate, week }: { snipe: Snipe; rate?: number; week?: PricePoint[] }) {
  if (!rate) return null;
  const reach = week ? reachOf(week, s.targetRate) : null;
  const start = s.createdRate ?? rate;
  const span = s.targetRate - start;
  const pct = span <= 0 ? 100 : Math.max(0, Math.min(100, ((rate - start) / span) * 100));
  const gap = ((s.targetRate - rate) / rate) * 100;
  return (
    <div className="mt-3.5">
      <div className="h-1.5 overflow-hidden rounded-full bg-line-strong/50">
        <div
          className={`h-full rounded-full transition-[width] duration-700 ${gap <= 0 ? 'bg-positive' : 'bg-accent'}`}
          style={{ width: `${Math.max(pct, 3)}%` }}
        />
      </div>
      <p className="num mt-2 flex flex-wrap justify-between gap-x-4 text-[12px] text-muted">
        {gap <= 0 ? (
          <span className="text-positive">{t('At target, fires on the next check')}</span>
        ) : (
          <>
            <span>{t('{pct} to go', { pct: formatPct(gap) })}</span>
            {reach && <span>{reachShort(reach)}</span>}
          </>
        )}
      </p>
    </div>
  );
}

function TxLink({ href, children }: { href?: string; children: ReactNode }) {
  if (!href) return <span>{children}</span>;
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-accent hover:underline">
      {children} ↗
    </a>
  );
}

function LiveNote({ snipe: s, busy }: { snipe: Snipe; busy: boolean }) {
  const d = s.deposit;
  if (s.status === 'AWAITING_DEPOSIT') {
    return busy ? (
      <span className="flex items-center gap-2">
        <Spinner className="size-3" /> {t('Signing and sending deposit…')}
      </span>
    ) : (
      <span>{t('Deposit {amount} to go live', { amount: d ? xlm(d.amount) : '' })}</span>
    );
  }
  if (s.status === 'EXECUTING') return <span>{s.kind === 'alert' ? t('Sending alert…') : t('Paying out…')}</span>;
  if (s.kind === 'alert') return <span>{t('Message only, nothing is sent')}</span>;
  return d?.txHash ? <TxLink href={d.explorerUrl}>{t('Funded {amount}', { amount: xlm(d.amount) })}</TxLink> : null;
}

// the things worth knowing about a finished snipe without opening it
function attention(s: Snipe): ReactNode {
  if (s.refundKey && s.refund?.status !== 'SUCCESS') return <span className="text-warn">{s.refund ? t('Refund pending') : t('Refund queued')}</span>;
  if (s.payout?.status === 'PENDING') return <span className="text-warn">{t('Pending')}</span>;
  if (s.local?.status === 'HELD' || s.local?.status === 'FAILED' || localPending(s)) return <LocalLine snipe={s} />;
  if (s.refund) return <span className="text-muted">{refundText(s.refund)}</span>;
  const sv = savingsOf(s);
  return sv && Math.abs(sv.pct) >= 0.005 ? <span className={cx('num', sv.pct >= 0 ? 'text-positive' : 'text-negative')}>{formatSavings(sv)}</span> : null;
}

const refundText = (r: PayoutReceipt) => t(r.reference === 'taken-back' ? 'You took back {amount}' : 'Refunded {amount}', { amount: xlm(r.amount) });

function Links({ snipe: s }: { snipe: Snipe }) {
  const p = s.payout;
  const links = [
    p?.status === 'SUCCESS' && (
      <a key="receipt" href={`#/r/${s.id}`} target="_blank" rel="noreferrer" className="font-medium text-accent hover:underline">
        {t('Receipt')}
      </a>
    ),
    s.deposit?.txHash && (
      <TxLink key="in" href={s.deposit.explorerUrl}>
        {t('Funded {amount}', { amount: xlm(s.deposit.amount) })}
      </TxLink>
    ),
    p?.explorerUrl && (
      <TxLink key="out" href={p.explorerUrl}>
        {t('Paid through')} {t(PROVIDER_LABEL[p.provider])}
      </TxLink>
    ),
    s.local?.explorerUrl && (
      <TxLink key="local" href={s.local.explorerUrl}>
        {t('Payment to Gaian')}
      </TxLink>
    ),
    s.refund?.status === 'SUCCESS' && (
      <TxLink key="back" href={s.refund.explorerUrl}>
        {refundText(s.refund)}
      </TxLink>
    ),
  ].filter(Boolean);
  return links.length ? <p className="flex flex-wrap gap-x-4 gap-y-1 pt-1">{links}</p> : null;
}

function LocalLine({ snipe: s }: { snipe: Snipe }) {
  const l = s.local;
  if (l?.status === 'COMPLETED') {
    return (
      <span className="num block">
        <span className="text-positive">{t("{amount} completed in Gaian's sandbox", { amount: formatLocal(s.pair, l.amount) })}</span>
        {l.sharedId && <span className="text-faint"> · {t('Sent under the shared test ID')}</span>}
      </span>
    );
  }
  if (l?.status === 'HELD') {
    return <span className="block text-warn">{t("Gaian couldn't finish this payment. We're checking it, then your deposit comes back.")}</span>;
  }
  if (l?.status === 'FAILED') {
    return (
      <span className="block text-warn" title={l.error}>
        {t("Gaian couldn't finish this payment, so treat that part as simulated.")}
      </span>
    );
  }
  return (
    <span className="flex items-center gap-2 text-muted">
      <Spinner className="size-3" /> {t('Gaian is paying your family…')}
    </span>
  );
}
