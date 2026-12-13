import { formatAmount, formatDateTime, formatRate } from '../lib/format';
import { t } from '../i18n';
import type { Snipe } from '../lib/types';
import { EscrowLine } from './Escrow';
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
  onTakeBack,
}: {
  plan: Snipe;
  months: Snipe[]; // this plan's monthly snipes
  pending: string | null;
  onFund: (id: string) => Promise<void>;
  onNextMonth?: (id: string) => Promise<void>; // demo only
  onCancel: (id: string) => Promise<void>;
  onTakeBack: (id: string) => Promise<void>;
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
            <span className="text-[14px] font-medium text-muted">{t('USDC a month')}</span>
          </p>
          <p className="mt-0.5 text-[13px] text-muted">
            {plan.pair} ≥ <span className="num text-fg">{formatRate(plan.pair, plan.targetRate)}</span> · {t('watch {n} days, then send at market', { n: p.windowDays })}
          </p>
        </div>
        <StatusBadge status={plan.status === 'WATCHING' ? 'WATCHING' : plan.status} />
      </div>

      {/* one dot per month */}
      <ol className="mt-4 flex flex-wrap gap-1.5" aria-label={t('Month {m} of {n}', { m: p.cycle, n: p.months })}>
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

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="space-y-1">
        <p className="text-[13px] text-muted">
          {plan.status === 'AWAITING_DEPOSIT'
            ? t('Deposit {amount} for all {n} months to start', { amount: plan.deposit ? `${Number(plan.deposit.amount).toLocaleString('en-US', { maximumFractionDigits: 2 })} XLM` : '', n: p.months })
            : plan.status === 'CANCELLED'
              ? t('Cancelled after {paid} of {n} paid', { paid, n: p.months }) + (plan.refund?.status === 'SUCCESS' ? t(', unused months refunded') : plan.refundXlm ? t(', refund on its way') : '')
              : plan.status === 'EXECUTED'
                ? t('All {n} months done, {paid} paid', { n: p.months, paid })
                : running
                  ? t("Month {m} of {n} is watching. It's in the list below.", { m: running.month ?? '', n: p.months })
                  : p.cycle < p.months
                    ? t('{paid} of {n} paid. Month {m} starts {when}.', { paid, n: p.months, m: p.cycle + 1, when: p.nextStartAt ? formatDateTime(p.nextStartAt) : t('soon') })
                    : t('{paid} of {n} paid, wrapping up', { paid, n: p.months })}
        </p>
        <EscrowLine snipe={plan} disabled={busy} onTakeBack={onTakeBack} />
        </div>
        {(plan.status === 'AWAITING_DEPOSIT' || active) && (
          <div className="flex gap-2">
            {plan.status === 'AWAITING_DEPOSIT' ? (
              <Button size="sm" variant="primary" loading={pending === plan.id} disabled={busy} onClick={() => onFund(plan.id)}>
                {t('Deposit')}
              </Button>
            ) : (
              canStart && onNextMonth && (
                <Button size="sm" loading={pending === plan.id} disabled={busy} onClick={() => onNextMonth(plan.id)} title={t('Demo: skip the wait')}>
                  {t('Run next month now')}
                </Button>
              )
            )}
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => onCancel(plan.id)}>
              {t('Cancel plan')}
            </Button>
          </div>
        )}
      </div>
    </li>
  );
}
