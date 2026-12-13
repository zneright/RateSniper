import { useMemo, useState, type ReactNode } from 'react';
import { getLang, t } from '../i18n';
import { Icon } from '../components/Icon';
import { LogoLoader } from '../components/Logo';
import { Button, Card, CardHeader, Segmented, Spinner, StatusBadge } from '../components/ui';
import { PageTitle } from './Vault';
import { EditSnipe } from '../components/EditSnipe';
import { EscrowLine, EscrowRescue } from '../components/Escrow';
import { PlanCard } from '../components/PlanCard';
import type { SnipeEdit } from '../lib/api';
import { useWeekHistories } from '../hooks/useWeekHistories';
import { reachOf, reachShort } from '../lib/reach';
import type { PricePoint } from '../lib/types';
import {
  REASON_LABEL,
  describeRecipient,
  formatAmount,
  formatLocal,
  formatDateTime,
  formatPct,
  formatRate,
  formatSavings,
  localPending,
  savingsOf,
  shortAddress,
  timeAgo,
} from '../lib/format';
import type { EscrowRef, PayoutReceipt, RateMap, Snipe } from '../lib/types';

type Filter = 'all' | 'watching' | 'executed';

type DemoResult = { ok: true; snipe: Snipe; seconds: number } | { ok: false; message: string };

const PROVIDER_LABEL = {
  fystack: 'Fystack MPC',
  'stellar-testnet': 'Testnet treasury',
} as const;

export function Snipes({
  snipes,
  rates,
  loading,
  error,
  pending,
  payoutProvider,
  demoMode,
  onSimulate,
  onCancel,
  onFund,
  onNewSnipe,
  onRetry,
  onEdit,
  onNextMonth,
  onTakeBack,
  owner,
  withdraw,
}: {
  snipes: Snipe[];
  rates: RateMap;
  loading: boolean;
  error: string | null;
  pending: string | null;
  payoutProvider?: keyof typeof PROVIDER_LABEL;
  demoMode: boolean;
  onSimulate: (id: string) => Promise<Snipe>;
  onCancel: (id: string) => Promise<void>;
  onFund: (id: string) => Promise<void>;
  onNewSnipe: () => void;
  onRetry?: () => void;
  onEdit: (id: string, patch: SnipeEdit) => Promise<void>;
  onNextMonth: (id: string) => Promise<void>;
  onTakeBack: (id: string) => Promise<void>;
  owner: string;
  withdraw: (e: EscrowRef) => Promise<string>;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const [demo, setDemo] = useState<DemoResult | null>(null);

  const sorted = useMemo(() => [...snipes].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [snipes]);
  // plans get their own cards; their monthly snipes stay in the list like any other
  const plans = sorted.filter((s) => s.kind === 'plan');
  const rows = sorted.filter((s) => s.kind !== 'plan').filter((s) =>
    filter === 'all' ? true : filter === 'watching' ? s.status === 'AWAITING_DEPOSIT' || s.status === 'WATCHING' || s.status === 'EXECUTING' : s.status === 'EXECUTED' || s.status === 'FAILED' || s.status === 'CANCELLED' || s.status === 'ALERTED',
  );
  const nextUp = sorted.find((s) => s.status === 'WATCHING' && s.kind !== 'alert');
  const watchingCount = snipes.filter((s) => s.status === 'WATCHING' && s.kind !== 'plan').length;
  // a week of history per pair, for the "reached N times" line on watching snipes
  const week = useWeekHistories(snipes.filter((s) => s.status === 'WATCHING' && s.kind !== 'plan').map((s) => s.pair));

  const [editing, setEditing] = useState<string | null>(null);

  const simulate = async (id: string) => {
    setDemo(null);
    const started = performance.now();
    try {
      const snipe = await onSimulate(id);
      if (snipe.status === 'ALERTED') return;
      const seconds = (performance.now() - started) / 1000;
      setDemo(
        snipe.status === 'EXECUTED'
          ? { ok: true, snipe, seconds }
          : { ok: false, message: [snipe.error ? t(snipe.error) : t('Snipe ended as {status}', { status: snipe.status }), snipe.refundKey && t('Nothing was sent, and your deposit goes back to your wallet.')].filter(Boolean).join('. ') },
      );
    } catch (err) {
      setDemo({ ok: false, message: err instanceof Error ? err.message : t('Simulation failed') });
    }
  };

  return (
    <div className="space-y-6">
      <PageTitle
        title="Snipes"
        action={
          <Button variant="primary" onClick={onNewSnipe}>
            <Icon name="plus" className="size-4" /> {t('New snipe')}
          </Button>
        }
      />
      {demoMode && (
      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[15px] font-semibold">{t('Demo mode')}</p>
            <p className="mt-0.5 text-[13px] text-muted">
              {nextUp
                ? t('Pays your newest snipe now, as if {pair} had reached {rate}.', { pair: nextUp.pair, rate: formatRate(nextUp.pair, nextUp.targetRate) })
                : t('Create a snipe, then trigger it here without waiting for the market to move.')}
            </p>
          </div>
          <Button
            variant="primary"
            disabled={!nextUp || pending !== null}
            loading={pending !== null && pending === nextUp?.id}
            onClick={() => nextUp && simulate(nextUp.id)}
          >
            {t('Simulate rate hit')}
          </Button>
        </div>

        {pending && (
          <div className="flex items-center gap-2 border-t border-line px-5 py-3 text-[13px] text-muted">
            <Spinner /> {payoutProvider ? t('Executing payout via {provider}…', { provider: PROVIDER_LABEL[payoutProvider] }) : t('Executing payout…')}
          </div>
        )}

        {!pending && demo && (
          <div className="border-t border-line px-5 py-3 text-[13px]">
            {demo.ok ? (
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-positive">{t('Paid in {s}s', { s: demo.seconds.toFixed(1) })}</span>
                <span className="text-muted">
                  {demo.snipe.payout?.amount} {demo.snipe.payout?.asset} {t('to')}{' '}
                  {shortAddress(demo.snipe.payout?.destination ?? '', 5)}
                </span>
                {demo.snipe.payout?.explorerUrl && (
                  <a href={demo.snipe.payout.explorerUrl} target="_blank" rel="noreferrer" className="font-medium text-accent underline-offset-2 hover:underline">
                    {t('View transaction')} ↗
                  </a>
                )}
              </p>
            ) : (
              <p className="text-negative">{demo.message}</p>
            )}
          </div>
        )}
      </div>
      )}

      {plans.length > 0 && (
        <Card>
          <CardHeader title="Monthly plans" />
          <ul className="divide-y divide-line">
            {plans.map((p) => (
              <PlanCard
                key={p.id}
                plan={p}
                months={snipes.filter((s) => s.planId === p.id)}
                pending={pending}
                onFund={onFund}
                onNextMonth={demoMode ? onNextMonth : undefined}
                onCancel={onCancel}
                onTakeBack={onTakeBack}
              />
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <CardHeader
          title="All snipes"
          description={t('{w} watching · {d} done', { w: watchingCount, d: snipes.length - watchingCount })}
          action={
            <Segmented<Filter>
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: 'All' },
                { value: 'watching', label: 'Watching' },
                { value: 'executed', label: 'History' },
              ]}
            />
          }
        />

        {error && snipes.length === 0 ? (
          <div className="px-5 py-14 text-center">
            <p className="text-sm text-negative">{t("Couldn't load snipes")}</p>
            <p className="mx-auto mt-1 max-w-md text-[13px] text-muted">{t(error)}</p>
            {onRetry && (
              <Button size="sm" className="mt-4" onClick={onRetry}>
                {t('Try again')}
              </Button>
            )}
            <EscrowRescue owner={owner} onTakeBack={withdraw} />
          </div>
        ) : loading && snipes.length === 0 ? (
          <div className="flex justify-center px-5 py-14">
            <LogoLoader label={t('Loading snipes')} />
          </div>
        ) : rows.length === 0 ? (
          <div className="px-5 py-14 text-center">
            <p className="text-sm">{snipes.length ? t('Nothing here') : t('No snipes yet')}</p>
            <p className="mt-1 text-[13px] text-muted">
              {snipes.length ? t('Try another filter.') : t('Pick a pair and a target rate to get started.')}
            </p>
            {!snipes.length && (
              <Button size="sm" className="mt-4" onClick={onNewSnipe}>
                {t('New snipe')}
              </Button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((s) => (
              <li key={s.id} className="px-5 py-5 transition-colors hover:bg-raised/40">
                <div className="flex items-start gap-4">
                  <span className="hidden size-10 shrink-0 items-center justify-center rounded-full bg-raised text-[12px] font-semibold text-muted sm:flex">
                    {s.pair.split('/')[1]}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                      <div className="min-w-0">
                        {s.kind === 'alert' ? (
                          <>
                            <p className="flex items-center gap-2 text-[17px] font-semibold tracking-tight">
                              <Icon name="bell" className="size-4 text-accent" /> {t('Rate alert')}
                            </p>
                            <p className="mt-0.5 text-[13px] text-muted">{t('Message only, nothing is sent')}</p>
                          </>
                        ) : (
                          <>
                        <p className="num text-[17px] font-semibold tracking-tight">
                          {formatAmount(s.amount)} <span className="text-[14px] font-medium text-muted">USDC</span>
                        </p>
                        <p className="mt-0.5 truncate text-[13px] text-muted">
                          {t('to')}{' '}
                          <span className={s.recipient.kind === 'stellar' ? 'font-mono text-[12px] text-fg' : 'text-fg'}>
                            {describeRecipient(s.recipient)}
                          </span>
                        </p>
                          </>
                        )}
                      </div>
                      <StatusBadge status={s.status} />
                    </div>

                    <div className="mt-3 flex flex-wrap items-baseline gap-x-2 text-[13px]">
                      {s.month && (
                        <span className="rounded-full bg-accent/10 px-2 py-0.5 text-[11px] font-medium text-accent">
                          {plans.find((p) => p.id === s.planId)?.plan
                            ? t('Month {m} of {n}', { m: s.month, n: plans.find((p) => p.id === s.planId)!.plan!.months })
                            : t('Month {m}', { m: s.month })}
                        </span>
                      )}
                      <span className="text-muted">{s.pair}</span>
                      <span className="num font-medium">≥ {formatRate(s.pair, s.targetRate)}</span>
                      <SafetyNets snipe={s} />
                      <span className="num ml-auto text-[12px] text-faint">
                        {formatDateTime(s.createdAt)}
                        {s.editedAt && ` · ${t('edited')}`}
                      </span>
                    </div>

                    {s.status === 'WATCHING' && <Progress snipe={s} rate={rates[s.pair]?.value} week={week[s.pair]} />}

                    {s.kind !== 'alert' && <Timeline snipe={s} />}

                    <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
                      <div className="min-w-0 text-[13px] text-muted">
                        <Result snipe={s} busy={pending === s.id} />
                        {!s.planId && <EscrowLine snipe={s} disabled={pending !== null} onTakeBack={onTakeBack} />}
                      </div>
                      {(s.status === 'AWAITING_DEPOSIT' || s.status === 'WATCHING') && (
                        <div className="flex gap-2">
                          {s.status === 'AWAITING_DEPOSIT' ? (
                            <Button size="sm" variant="primary" loading={pending === s.id} disabled={pending !== null} onClick={() => onFund(s.id)}>
                              {t('Deposit')}
                            </Button>
                          ) : (
                            demoMode && (
                            <Button size="sm" loading={pending === s.id} disabled={pending !== null} onClick={() => simulate(s.id)}>
                              {t('Simulate')}
                            </Button>
                            )
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={pending !== null}
                            aria-expanded={editing === s.id}
                            onClick={() => setEditing(editing === s.id ? null : s.id)}
                          >
                            {t('Edit')}
                          </Button>
                          <Button size="sm" variant="ghost" disabled={pending !== null} onClick={() => onCancel(s.id)}>
                            {t('Cancel')}
                          </Button>
                        </div>
                      )}
                    </div>

                    {editing === s.id && (s.status === 'AWAITING_DEPOSIT' || s.status === 'WATCHING') && (
                      <EditSnipe snipe={s} rate={rates[s.pair]?.value} onSave={(patch) => onEdit(s.id, patch)} onClose={() => setEditing(null)} />
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

// How far the rate has travelled from where it was when the snipe was set to the target.
function Progress({ snipe: s, rate, week }: { snipe: Snipe; rate?: number; week?: PricePoint[] }) {
  if (!rate) return null;
  const reach = week ? reachOf(week, s.targetRate) : null;
  const start = s.createdRate ?? rate;
  const span = s.targetRate - start;
  const pct = span <= 0 ? 100 : Math.max(0, Math.min(100, ((rate - start) / span) * 100));
  const gap = ((s.targetRate - rate) / rate) * 100;
  return (
    <div className="mt-3">
      <div className="h-1.5 overflow-hidden rounded-full bg-raised">
        <div
          className={`h-full rounded-full transition-[width] duration-700 ${gap <= 0 ? 'bg-positive' : 'bg-accent'}`}
          style={{ width: `${Math.max(pct, 3)}%` }}
        />
      </div>
      <p className="num mt-1.5 text-[12px] text-muted">
        {gap <= 0 ? (
          <span className="text-positive">{t('At target, fires on the next check')}</span>
        ) : (
          <>
            {t('Now {rate}', { rate: formatRate(s.pair, rate) })} · {t('{pct} to go', { pct: formatPct(gap) })}
            {reach && <span className="text-faint"> · {reachShort(reach)}</span>}
          </>
        )}
      </p>
    </div>
  );
}

const STEPS = ['Funded', 'Watching', 'Paid'];

function Timeline({ snipe: s }: { snipe: Snipe }) {
  if (s.status === 'CANCELLED' || s.status === 'FAILED') return null;
  // a QR payout has one more stop: their account
  const last = s.recipient.kind === 'bank' && Boolean(s.recipient.qr) && s.local?.status !== 'FAILED';
  const reached =
    s.status === 'AWAITING_DEPOSIT' ? 0 : s.status === 'WATCHING' ? 2 : s.status === 'EXECUTING' ? 2 : localPending(s) || s.local?.status === 'COMPLETED' ? 4 : 3;
  const labels = [...(s.deposit?.txHash || s.status === 'AWAITING_DEPOSIT' ? STEPS : ['Created', 'Watching', 'Paid']), ...(last ? ['Received'] : [])];
  return (
    <ol className="mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-1.5 text-[11px] font-medium sm:gap-x-2">
      {labels.map((label, i) => {
        const done = i < reached;
        const current = i === reached - 1 && (s.status !== 'EXECUTED' || localPending(s));
        return (
          <li key={label} className="flex items-center gap-1.5 sm:gap-2">
            {i > 0 && <span className={`h-px sm:w-8 ${labels.length > 3 ? 'w-2' : 'w-5'} ${done ? 'bg-accent/50' : 'bg-line-strong'}`} />}
            <span className={`flex items-center gap-1 sm:gap-1.5 ${done ? 'text-fg' : 'text-faint'}`}>
              <span
                className={`flex size-4 items-center justify-center rounded-full ${
                  done ? (current ? 'bg-info/15 text-info' : 'bg-accent text-white') : 'border border-line-strong'
                }`}
              >
                {done && !current && <Icon name="check" className="size-2.5" />}
                {current && <span className="size-1.5 animate-pulse rounded-full bg-info" />}
              </span>
              {t(label)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function SafetyNets({ snipe: s }: { snipe: Snipe }) {
  if (s.floorRate === undefined && !s.sendBy) return null;
  const parts = [
    s.floorRate !== undefined && t('or ≤ {rate}', { rate: formatRate(s.pair, s.floorRate) }),
    s.sendBy &&
      t('by {date}', { date: new Date(s.sendBy).toLocaleString(getLang() === 'fil' ? 'fil-PH' : getLang(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) }),
  ].filter(Boolean);
  return <span className="num text-[12px] text-muted">{parts.join(' · ')}</span>;
}

function SavingsLine({ snipe }: { snipe: Snipe }) {
  const sv = savingsOf(snipe);
  if (!sv || Math.abs(sv.pct) < 0.005) return null;
  return <div className={`num text-xs ${sv.pct >= 0 ? 'text-positive' : 'text-negative'}`}>{formatSavings(sv)}</div>;
}

const xlm = (amount: string) => `${Number(amount).toLocaleString('en-US', { maximumFractionDigits: 2 })} XLM`;

function TxLink({ href, children }: { href?: string; children: ReactNode }) {
  if (!href) return <>{children}</>;
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-accent hover:underline">
      {children} ↗
    </a>
  );
}

function Result({ snipe: s, busy }: { snipe: Snipe; busy: boolean }) {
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
  if (s.status === 'WATCHING') {
    if (s.kind === 'alert') return <span className="text-xs text-faint">{t('Watching every minute')}</span>;
    return d?.txHash ? (
      <span className="text-xs">
        <TxLink href={d.explorerUrl}>{t('Funded {amount}', { amount: xlm(d.amount) })}</TxLink>
      </span>
    ) : null;
  }
  if (s.status === 'EXECUTING') return <span>{s.kind === 'alert' ? t('Sending alert…') : t('Paying out…')}</span>;
  if (s.status === 'ALERTED') {
    return (
      <span className="text-xs">
        {t('Went off at')} <span className="num font-medium text-fg">{formatRate(s.pair, s.executedRate)}</span>
        {s.executedAt && <> · {timeAgo(s.executedAt)}</>}
      </span>
    );
  }
  if (s.status === 'CANCELLED') {
    const r = s.refund;
    return (
      <div className="space-y-1 text-xs">
        <div className="text-faint">{t('Cancelled')}{s.cancelledAt && <> · {timeAgo(s.cancelledAt)}</>}</div>
        {r || d?.txHash ? (
          <RefundLine refund={r} note={s.error && t(s.error)} />
        ) : (
          s.error && <span className="text-faint">{t(s.error)}</span>
        )}
      </div>
    );
  }
  if (s.status === 'FAILED') {
    return (
      <div className="space-y-1">
        <span className="line-clamp-2 text-negative" title={s.error}>
          {t(s.error ?? 'Payout failed')}
        </span>
        {s.refundKey && <RefundLine refund={s.refund} />}
      </div>
    );
  }
  if (s.status !== 'EXECUTED') return <span className="text-faint">—</span>;

  const p = s.payout;
  return (
    <div className="space-y-1">
      <div className="whitespace-nowrap">
        {s.triggerReason && s.triggerReason !== 'target' && (
          <span className={s.triggerReason === 'stop-loss' ? 'text-negative' : 'text-warn'}>{t(REASON_LABEL[s.triggerReason])} </span>
        )}
        @ <span className="num text-fg">{formatRate(s.pair, s.executedRate)}</span>
        {s.executedAt && <> · {timeAgo(s.executedAt)}</>}
        {s.triggeredBy === 'demo' && <span className="ml-1.5 text-[11px] text-faint">{t('demo')}</span>}
      </div>
      <SavingsLine snipe={s} />
      {p && (
        <div className="flex flex-wrap items-center gap-x-2 text-xs">
          {p.status === 'SUCCESS' && (
            <a href={`#/r/${s.id}`} target="_blank" rel="noreferrer" className="font-medium text-accent hover:underline">
              {t('Receipt')}
            </a>
          )}
          {p.explorerUrl ? (
            <a href={p.explorerUrl} target="_blank" rel="noreferrer" className="font-mono text-accent hover:underline">
              {p.txHash?.slice(0, 10)}… ↗
            </a>
          ) : (
            <span className="text-warn">{p.status === 'PENDING' ? t('Pending') : p.reference}</span>
          )}
          <span className="text-faint">
            {p.amount !== '—' && `${Number(p.amount).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${p.asset} · `}
            {t(PROVIDER_LABEL[p.provider])}
          </span>
        </div>
      )}
      {s.local || localPending(s) ? <LocalLine snipe={s} /> : null}
      {p?.note && (
        <p className="line-clamp-2 text-xs text-faint" title={p.note}>
          {p.note}
        </p>
      )}
    </div>
  );
}

function LocalLine({ snipe: s }: { snipe: Snipe }) {
  const l = s.local;
  if (l?.status === 'COMPLETED') {
    return (
      <p className="num text-xs">
        <span className="text-positive">{t("{amount} completed in Gaian's sandbox", { amount: formatLocal(s.pair, l.amount) })}</span>
        {l.explorerUrl && (
          <>
            {' · '}
            <TxLink href={l.explorerUrl}>{t('Payment to Gaian')}</TxLink>
          </>
        )}
        {l.sharedId && <span className="block text-faint">{t('Sent under the shared test ID')}</span>}
      </p>
    );
  }
  if (l?.status === 'HELD') {
    return <p className="text-xs text-warn">{t("Gaian couldn't finish this payment. We're checking it, then your deposit comes back.")}</p>;
  }
  if (l?.status === 'FAILED') {
    return (
      <p className="text-xs text-warn" title={l.error}>
        {t("Gaian couldn't finish this payment, so treat that part as simulated.")}
      </p>
    );
  }
  return (
    <p className="flex items-center gap-2 text-xs text-muted">
      <Spinner className="size-3" /> {t('Gaian is paying your family…')}
    </p>
  );
}

function RefundLine({ refund, note }: { refund?: PayoutReceipt; note?: string }) {
  return (
    <div className="text-xs">
      {refund?.status === 'SUCCESS' ? (
        <TxLink href={refund.explorerUrl}>{t(refund.reference === 'taken-back' ? 'You took back {amount}' : 'Refunded {amount}', { amount: xlm(refund.amount) })}</TxLink>
      ) : (
        <span className="text-warn">{refund ? t('Refund pending') : (note ?? t('Refund queued'))}</span>
      )}
    </div>
  );
}
