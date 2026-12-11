import { useMemo, useState, type ReactNode } from 'react';
import { Button, Card, CardHeader, Segmented, Spinner, StatusBadge } from '../components/ui';
import {
  REASON_LABEL,
  describeRecipient,
  formatAmount,
  formatDateTime,
  formatPct,
  formatRate,
  formatSavings,
  savingsOf,
  shortAddress,
  timeAgo,
} from '../lib/format';
import type { RateMap, Snipe } from '../lib/types';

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
  onSimulate,
  onCancel,
  onFund,
  onNewSnipe,
}: {
  snipes: Snipe[];
  rates: RateMap;
  loading: boolean;
  error: string | null;
  pending: string | null;
  payoutProvider?: keyof typeof PROVIDER_LABEL;
  onSimulate: (id: string) => Promise<Snipe>;
  onCancel: (id: string) => Promise<void>;
  onFund: (id: string) => Promise<void>;
  onNewSnipe: () => void;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const [demo, setDemo] = useState<DemoResult | null>(null);

  const sorted = useMemo(() => [...snipes].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [snipes]);
  const rows = sorted.filter((s) =>
    filter === 'all' ? true : filter === 'watching' ? s.status === 'AWAITING_DEPOSIT' || s.status === 'WATCHING' || s.status === 'EXECUTING' : s.status === 'EXECUTED' || s.status === 'FAILED' || s.status === 'CANCELLED',
  );
  const nextUp = sorted.find((s) => s.status === 'WATCHING');
  const watchingCount = snipes.filter((s) => s.status === 'WATCHING').length;

  const simulate = async (id: string) => {
    setDemo(null);
    const started = performance.now();
    try {
      const snipe = await onSimulate(id);
      const seconds = (performance.now() - started) / 1000;
      setDemo(
        snipe.status === 'EXECUTED'
          ? { ok: true, snipe, seconds }
          : { ok: false, message: snipe.error ?? `Snipe ended as ${snipe.status}` },
      );
    } catch (err) {
      setDemo({ ok: false, message: err instanceof Error ? err.message : 'Simulation failed' });
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-line bg-surface">
        <div className="flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="flex items-center gap-2 text-sm font-medium">
              Demo mode
              <span className="rounded border border-line-strong px-1.5 py-px font-mono text-[10px] text-muted">JUDGES</span>
            </p>
            <p className="mt-0.5 text-[13px] text-muted">
              {nextUp
                ? `Pretends the oracle just printed ${nextUp.pair} ${formatRate(nextUp.pair, nextUp.targetRate)} and runs the real payout for the newest watching snipe.`
                : 'Create a snipe, then trigger it here without waiting for the market to move.'}
            </p>
          </div>
          <Button
            variant="primary"
            disabled={!nextUp || pending !== null}
            loading={pending !== null && pending === nextUp?.id}
            onClick={() => nextUp && simulate(nextUp.id)}
          >
            Simulate rate hit
          </Button>
        </div>

        {pending && (
          <div className="flex items-center gap-2 border-t border-line px-5 py-3 text-[13px] text-muted">
            <Spinner /> Executing payout{payoutProvider ? ` via ${PROVIDER_LABEL[payoutProvider]}` : ''}…
          </div>
        )}

        {!pending && demo && (
          <div className="border-t border-line px-5 py-3 text-[13px]">
            {demo.ok ? (
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-positive">Paid in {demo.seconds.toFixed(1)}s</span>
                <span className="text-muted">
                  {demo.snipe.payout?.amount} {demo.snipe.payout?.asset} to{' '}
                  {shortAddress(demo.snipe.payout?.destination ?? '', 5)}
                </span>
                {demo.snipe.payout?.explorerUrl && (
                  <a href={demo.snipe.payout.explorerUrl} target="_blank" rel="noreferrer" className="text-fg underline-offset-2 hover:underline">
                    View transaction ↗
                  </a>
                )}
              </p>
            ) : (
              <p className="text-negative">{demo.message}</p>
            )}
          </div>
        )}
      </div>

      <Card>
        <CardHeader
          title="Snipes"
          description={`${watchingCount} watching · ${snipes.length - watchingCount} done`}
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
            <p className="text-sm text-negative">Couldn't load snipes</p>
            <p className="mt-1 text-[13px] text-muted">{error}</p>
          </div>
        ) : loading && snipes.length === 0 ? (
          <div className="flex items-center justify-center gap-2 px-5 py-14 text-[13px] text-muted">
            <Spinner /> Loading
          </div>
        ) : rows.length === 0 ? (
          <div className="px-5 py-14 text-center">
            <p className="text-sm">{snipes.length ? 'Nothing here' : 'No snipes yet'}</p>
            <p className="mt-1 text-[13px] text-muted">
              {snipes.length ? 'Try another filter.' : 'Pick a pair and a target rate to get started.'}
            </p>
            {!snipes.length && (
              <Button size="sm" className="mt-4" onClick={onNewSnipe}>
                New snipe
              </Button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th className="px-5 py-2.5 font-normal">Created</th>
                  <th className="px-5 py-2.5 font-normal">Trigger</th>
                  <th className="px-5 py-2.5 text-right font-normal">Amount</th>
                  <th className="px-5 py-2.5 font-normal">Recipient</th>
                  <th className="px-5 py-2.5 font-normal">Status</th>
                  <th className="px-5 py-2.5 font-normal">Result</th>
                  <th className="px-5 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.id} className="border-b border-line align-top last:border-0 hover:bg-raised/50">
                    <td className="num px-5 py-3.5 whitespace-nowrap text-muted">{formatDateTime(s.createdAt)}</td>
                    <td className="px-5 py-3.5 whitespace-nowrap">
                      <span className="text-muted">{s.pair}</span>{' '}
                      <span className="num font-medium">≥ {formatRate(s.pair, s.targetRate)}</span>
                      <SafetyNets snipe={s} />
                      {s.status === 'WATCHING' && <Distance snipe={s} rate={rates[s.pair]?.value} />}
                    </td>
                    <td className="num px-5 py-3.5 text-right whitespace-nowrap">
                      {formatAmount(s.amount)} <span className="text-faint">USDC</span>
                    </td>
                    <td className="px-5 py-3.5 whitespace-nowrap">
                      <span className={s.recipient.kind === 'stellar' ? 'font-mono text-[13px]' : ''}>
                        {describeRecipient(s.recipient)}
                      </span>
                    </td>
                    <td className="px-5 py-3.5">
                      <StatusBadge status={s.status} />
                    </td>
                    <td className="max-w-[280px] px-5 py-3.5 text-[13px] text-muted">
                      <Result snipe={s} busy={pending === s.id} />
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {s.status === 'AWAITING_DEPOSIT' && (
                        <div className="flex justify-end gap-1">
                          <Button
                            size="sm"
                            variant="primary"
                            loading={pending === s.id}
                            disabled={pending !== null}
                            onClick={() => onFund(s.id)}
                          >
                            Deposit
                          </Button>
                          <Button size="sm" variant="ghost" disabled={pending !== null} onClick={() => onCancel(s.id)}>
                            Cancel
                          </Button>
                        </div>
                      )}
                      {s.status === 'WATCHING' && (
                        <div className="flex justify-end gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={pending === s.id}
                            disabled={pending !== null}
                            onClick={() => simulate(s.id)}
                          >
                            Simulate
                          </Button>
                          <Button size="sm" variant="ghost" disabled={pending !== null} onClick={() => onCancel(s.id)}>
                            Cancel
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function SafetyNets({ snipe: s }: { snipe: Snipe }) {
  if (s.floorRate === undefined && !s.sendBy) return null;
  const parts = [
    s.floorRate !== undefined && `or ≤ ${formatRate(s.pair, s.floorRate)}`,
    s.sendBy &&
      `by ${new Date(s.sendBy).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`,
  ].filter(Boolean);
  return <div className="num mt-0.5 text-xs text-muted">{parts.join(' · ')}</div>;
}

function SavingsLine({ snipe }: { snipe: Snipe }) {
  const sv = savingsOf(snipe);
  if (!sv || Math.abs(sv.pct) < 0.005) return null;
  return <div className={`num text-xs ${sv.pct >= 0 ? 'text-positive' : 'text-negative'}`}>{formatSavings(sv)}</div>;
}

function Distance({ snipe, rate }: { snipe: Snipe; rate?: number }) {
  if (!rate) return null;
  const gap = ((snipe.targetRate - rate) / rate) * 100;
  return (
    <div className="num mt-0.5 text-xs text-faint">
      {gap <= 0 ? <span className="text-positive">At target, fires on next check</span> : `${formatPct(gap)} away · now ${formatRate(snipe.pair, rate)}`}
    </div>
  );
}

const xlm = (amount: string) => `${Number(amount).toLocaleString('en-US', { maximumFractionDigits: 2 })} XLM`;

function TxLink({ href, children }: { href?: string; children: ReactNode }) {
  if (!href) return <>{children}</>;
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-fg hover:underline">
      {children} ↗
    </a>
  );
}

function Result({ snipe: s, busy }: { snipe: Snipe; busy: boolean }) {
  const d = s.deposit;
  if (s.status === 'AWAITING_DEPOSIT') {
    return busy ? (
      <span className="flex items-center gap-2">
        <Spinner className="size-3" /> Signing and sending deposit…
      </span>
    ) : (
      <span>Deposit {d ? xlm(d.amount) : ''} to go live</span>
    );
  }
  if (s.status === 'WATCHING') {
    return d?.txHash ? (
      <span className="text-xs">
        <TxLink href={d.explorerUrl}>Funded {xlm(d.amount)}</TxLink>
      </span>
    ) : (
      <span className="text-xs text-faint">Demo, unfunded</span>
    );
  }
  if (s.status === 'EXECUTING') return <span>Paying out…</span>;
  if (s.status === 'CANCELLED') {
    const r = s.refund;
    return (
      <div className="space-y-1 text-xs">
        <div className="text-faint">Cancelled{s.cancelledAt && <> · {timeAgo(s.cancelledAt)}</>}</div>
        {r?.status === 'SUCCESS' ? (
          <TxLink href={r.explorerUrl}>Refunded {xlm(r.amount)}</TxLink>
        ) : r ? (
          <span className="text-warn">Refund pending</span>
        ) : d?.txHash ? (
          <span className="text-warn">{s.error ?? 'Refund queued'}</span>
        ) : (
          s.error && <span className="text-faint">{s.error}</span>
        )}
      </div>
    );
  }
  if (s.status === 'FAILED') {
    return (
      <span className="line-clamp-2 text-negative" title={s.error}>
        {s.error ?? 'Payout failed'}
      </span>
    );
  }
  if (s.status !== 'EXECUTED') return <span className="text-faint">—</span>;

  const p = s.payout;
  return (
    <div className="space-y-1">
      <div className="whitespace-nowrap">
        {s.triggerReason && s.triggerReason !== 'target' && (
          <span className={s.triggerReason === 'stop-loss' ? 'text-negative' : 'text-warn'}>{REASON_LABEL[s.triggerReason]} </span>
        )}
        @ <span className="num text-fg">{formatRate(s.pair, s.executedRate)}</span>
        {s.executedAt && <> · {timeAgo(s.executedAt)}</>}
        {s.triggeredBy === 'demo' && <span className="ml-1.5 text-[11px] text-faint">demo</span>}
      </div>
      <SavingsLine snipe={s} />
      {p && (
        <div className="flex flex-wrap items-center gap-x-2 text-xs">
          {p.explorerUrl ? (
            <a href={p.explorerUrl} target="_blank" rel="noreferrer" className="font-mono text-fg hover:underline">
              {p.txHash?.slice(0, 10)}… ↗
            </a>
          ) : (
            <span className="text-warn">{p.status === 'PENDING' ? 'Pending' : p.reference}</span>
          )}
          <span className="text-faint">
            {p.amount !== '—' && `${Number(p.amount).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${p.asset} · `}
            {PROVIDER_LABEL[p.provider]}
          </span>
        </div>
      )}
      {p?.note && (
        <p className="line-clamp-2 text-xs text-faint" title={p.note}>
          {p.note}
        </p>
      )}
    </div>
  );
}
