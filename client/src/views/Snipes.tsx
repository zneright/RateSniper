import { useMemo, useState } from 'react';
import { t } from '../i18n';
import { Icon } from '../components/Icon';
import { LogoLoader } from '../components/Logo';
import { Button, Card, CardHeader, Segmented, Spinner } from '../components/ui';
import { PageTitle } from './Vault';
import { EscrowRescue } from '../components/Escrow';
import { PlanCard } from '../components/PlanCard';
import { LiveSnipe, PROVIDER_LABEL, PastSnipe, isLive } from '../components/SnipeRow';
import type { SnipeEdit } from '../lib/api';
import { useWeekHistories } from '../hooks/useWeekHistories';
import { formatRate, shortAddress } from '../lib/format';
import type { EscrowRef, RateMap, Snipe } from '../lib/types';

type Filter = 'all' | 'watching' | 'executed';

type DemoResult = { ok: true; snipe: Snipe; seconds: number } | { ok: false; message: string };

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
  const rows = sorted.filter((s) => s.kind !== 'plan');
  const live = filter === 'executed' ? [] : rows.filter(isLive);
  const past = filter === 'watching' ? [] : rows.filter((s) => !isLive(s));
  const nextUp = sorted.find((s) => s.status === 'WATCHING' && s.kind !== 'alert');
  const watchingCount = snipes.filter((s) => s.status === 'WATCHING' && s.kind !== 'plan').length;
  // a week of history per pair, for the "reached N times" line on watching snipes
  const week = useWeekHistories(snipes.filter((s) => s.status === 'WATCHING' && s.kind !== 'plan').map((s) => s.pair));

  const [editing, setEditing] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [firing, setFiring] = useState(false);
  const monthsOf = (s: Snipe) => plans.find((p) => p.id === s.planId)?.plan?.months;

  const simulate = async (id: string) => {
    setDemo(null);
    setFiring(true);
    const started = performance.now();
    try {
      const snipe = await onSimulate(id);
      if (snipe.status === 'ALERTED') return;
      setOpen(id);
      const seconds = (performance.now() - started) / 1000;
      setDemo(
        snipe.status === 'EXECUTED'
          ? { ok: true, snipe, seconds }
          : { ok: false, message: [snipe.error ? t(snipe.error) : t('Snipe ended as {status}', { status: snipe.status }), snipe.refundKey && t('Nothing was sent, and your deposit goes back to your wallet.')].filter(Boolean).join('. ') },
      );
    } catch (err) {
      setDemo({ ok: false, message: err instanceof Error ? err.message : t('Simulation failed') });
    } finally {
      setFiring(false);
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
            loading={firing && pending === nextUp?.id}
            onClick={() => nextUp && simulate(nextUp.id)}
          >
            {t('Simulate rate hit')}
          </Button>
        </div>

        {firing && (
          <div className="flex items-center gap-2 border-t border-line px-5 py-3 text-[13px] text-muted">
            <Spinner /> {payoutProvider ? t('Executing payout via {provider}…', { provider: PROVIDER_LABEL[payoutProvider] }) : t('Executing payout…')}
          </div>
        )}

        {!firing && demo && (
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
          description={t('{w} watching · {d} done', { w: watchingCount, d: rows.filter((s) => !isLive(s)).length })}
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
        ) : live.length + past.length === 0 ? (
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
          <>
            {live.length > 0 && (
              <ul className="divide-y divide-line">
                {live.map((s) => (
                  <LiveSnipe
                    key={s.id}
                    snipe={s}
                    months={monthsOf(s)}
                    rate={rates[s.pair]?.value}
                    week={week[s.pair]}
                    pending={pending}
                    editing={editing === s.id}
                    onEditToggle={() => setEditing(editing === s.id ? null : s.id)}
                    onEdit={(patch) => onEdit(s.id, patch)}
                    onFund={() => void onFund(s.id)}
                    onSimulate={demoMode ? () => void simulate(s.id) : undefined}
                    onCancel={() => void onCancel(s.id)}
                    onTakeBack={onTakeBack}
                  />
                ))}
              </ul>
            )}
            {past.length > 0 && (
              <>
                {live.length > 0 && <h3 className="border-y border-line bg-raised/40 px-5 py-2 text-[13px] font-medium text-muted">{t('History')}</h3>}
                <ul className="divide-y divide-line">
                  {past.map((s) => (
                    <PastSnipe key={s.id} snipe={s} months={monthsOf(s)} open={open === s.id} onToggle={() => setOpen(open === s.id ? null : s.id)} />
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
