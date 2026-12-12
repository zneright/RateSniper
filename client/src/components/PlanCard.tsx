import { formatAmount, formatDateTime, formatRate } from '../lib/format';
import type { Snipe } from '../lib/types';
import { Icon } from './Icon';
import { Button, StatusBadge } from './ui';

const LIVE = new Set<Snipe['status']>(['AWAITING_DEPOSIT', 'WATCHING', 'EXECUTING']);

export function PlanCard({
  plan,
  months,
  pending,
  onFund,
  onNextMonth,
  onCancel,
}: {
  plan: Snipe;
  months: Snipe[]; // this plan's monthly snipes
  pending: string | null;
  onFund: (id: string) => Promise<void>;
  onNextMonth: (id: string) => Promise<void>;
  onCancel: (id: string) => Promise<void>;
}) {
  const p = plan.plan!;
  const running = months.find((m) => LIVE.has(m.status));
  const paid = months.filter((m) => m.status === 'EXECUTED').length;
  const active = plan.status === 'WATCHING';
  const canStart = active && !running && p.cycle < p.months;
  const busy = pending !== null;

  return (
    <li className="px-5 py-5">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[17px] font-semibold tracking-tight">
            <Icon name="calendar" className="size-4 text-accent" />
            <span className="num">{formatAmount(plan.amount)}</span>
            <span className="text-[14px] font-medium text-muted">USDC a month</span>
          </p>
          <p className="mt-0.5 text-[13px] text-muted">
            {plan.pair} ≥ <span className="num text-fg">{formatRate(plan.pair, plan.targetRate)}</span> · watch {p.windowDays} days,
            then send at market
          </p>
        </div>
        <StatusBadge status={plan.status === 'WATCHING' ? 'WATCHING' : plan.status} />
      </div>

      {/* one dot per month */}
      <ol className="mt-4 flex flex-wrap gap-1.5" aria-label={`Month ${p.cycle} of ${p.months}`}>
        {Array.from({ length: p.months }, (_, i) => {
          const m = months.find((x) => x.month === i + 1);
          const tone = !m
            ? 'bg-raised text-faint'
            : m.status === 'EXECUTED'
              ? 'bg-positive/15 text-positive'
              : LIVE.has(m.status)
                ? 'bg-accent/15 text-accent'
                : 'bg-raised text-muted line-through';
          return (
            <li key={i} className={`num flex h-7 min-w-12 items-center justify-center rounded-full px-2.5 text-[12px] font-medium ${tone}`}>
              M{i + 1}
            </li>
          );
        })}
      </ol>

      <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
        <p className="text-[13px] text-muted">
          {plan.status === 'AWAITING_DEPOSIT'
            ? `Deposit ${plan.deposit ? `${Number(plan.deposit.amount).toLocaleString('en-US', { maximumFractionDigits: 2 })} XLM` : ''} for all ${p.months} months to start`
            : plan.status === 'CANCELLED'
              ? `Cancelled after ${paid} of ${p.months} paid${plan.refund?.status === 'SUCCESS' ? ', unused months refunded' : plan.refundXlm ? ', refund on its way' : ''}`
              : plan.status === 'EXECUTED'
                ? `All ${p.months} months done, ${paid} paid`
                : running
                  ? `Month ${running.month} of ${p.months} is watching. It's in the list below.`
                  : p.cycle < p.months
                    ? `${paid} of ${p.months} paid. Month ${p.cycle + 1} starts ${p.nextStartAt ? formatDateTime(p.nextStartAt) : 'soon'}.`
                    : `${paid} of ${p.months} paid, wrapping up`}
          {!plan.deposit && plan.status !== 'CANCELLED' && <span className="text-faint"> · demo, unfunded</span>}
        </p>
        {(plan.status === 'AWAITING_DEPOSIT' || active) && (
          <div className="flex gap-2">
            {plan.status === 'AWAITING_DEPOSIT' ? (
              <Button size="sm" variant="primary" loading={pending === plan.id} disabled={busy} onClick={() => onFund(plan.id)}>
                Deposit
              </Button>
            ) : (
              canStart && (
                <Button size="sm" loading={pending === plan.id} disabled={busy} onClick={() => onNextMonth(plan.id)} title="Demo: skip the wait">
                  Run next month now
                </Button>
              )
            )}
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => onCancel(plan.id)}>
              Cancel plan
            </Button>
          </div>
        )}
      </div>
    </li>
  );
}
