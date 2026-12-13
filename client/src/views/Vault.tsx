import { useState, type ReactNode } from 'react';
import { RateChart } from '../components/RateChart';
import { Button, Card, CardHeader, Segmented, Select } from '../components/ui';
import { useRateHistory } from '../hooks/useRateHistory';
import { t } from '../i18n';
import { countryName, defaultPair, pairName, PAIRS } from '../lib/pairs';
import { formatAmount, formatPct, formatRate, savingsOf } from '../lib/format';
import { explorerContractUrl } from '../lib/stellar';
import type { HistoryRange, Pair, RateMap, Snipe } from '../lib/types';

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="px-5 py-4">
      <p className="text-[13px] text-muted">{label}</p>
      <p className="num mt-1 text-[24px] leading-tight font-bold tracking-tight">{value}</p>
      {sub && <p className="mt-0.5 text-[12px] text-faint">{sub}</p>}
    </div>
  );
}

export function Vault({
  account,
  alerts,
  rates,
  snipes,
  loading,
  onNewSnipe,
}: {
  account: ReactNode;
  alerts?: ReactNode;
  rates: RateMap;
  snipes: Snipe[];
  loading?: boolean;
  onNewSnipe: () => void;
}) {
  const watching = snipes.filter((s) => s.status === 'WATCHING' && s.kind !== 'plan');
  const executed = snipes.filter((s) => s.status === 'EXECUTED' && s.kind !== 'plan');
  const sent = executed.reduce((sum, s) => sum + s.amount, 0);
  const locked = watching.reduce((sum, s) => sum + s.amount, 0);
  const held = watching.reduce((sum, s) => sum + (s.deposit?.txHash ? Number(s.deposit.amount) : 0), 0);
  const [chartPair, setChartPair] = useState<Pair>(() => snipes.find((s) => s.status === 'WATCHING')?.pair ?? defaultPair());
  const [range, setRange] = useState<HistoryRange>('24h');
  const history = useRateHistory(chartPair, range);
  const chartRate = rates[chartPair]?.value;
  const chartTargets = watching
    .filter((s) => s.pair === chartPair)
    .map((s) => s.targetRate)
    .sort((a, b) => Math.abs(a - (chartRate ?? a)) - Math.abs(b - (chartRate ?? b)))
    .slice(0, 3)
    .map((value, i) => ({ value, label: t('Snipe'), active: i === 0 }));

  // what waiting earned, per local currency, across every executed snipe
  const saved = new Map<string, number>();
  for (const s of executed) {
    const sv = savingsOf(s);
    if (sv?.value !== undefined && sv.prefix) saved.set(sv.prefix, (saved.get(sv.prefix) ?? 0) + sv.value);
  }
  const savedText = [...saved].map(([p, v]) => `${v < 0 ? '−' : ''}${p}${formatAmount(Math.abs(v))}`).join(' · ');

  const count = (n: number) => (loading && snipes.length === 0 ? '—' : String(n));

  return (
    <div className="space-y-6">
      <PageTitle title="Home" />

      <div className="grid gap-6 lg:grid-cols-3">
        {account}

        <Card className="flex flex-col">
          <CardHeader title="Activity" />
          <div className="flex-1 divide-y divide-line">
            <Stat
              label={t('Watching')}
              value={count(watching.length)}
              sub={held > 0 ? t('{usdc} USDC · {xlm} XLM held', { usdc: formatAmount(locked), xlm: formatAmount(held) }) : t('{usdc} USDC queued', { usdc: formatAmount(locked) })}
            />
            <Stat label={t('Paid out')} value={count(executed.length)} sub={t('{usdc} USDC sent', { usdc: formatAmount(sent) })} />
            <Stat
              label={t('Saved by waiting')}
              value={savedText || '—'}
              sub={savedText ? t('vs the rate when each snipe was set') : t('Shows once a snipe pays out')}
            />
          </div>
        </Card>
      </div>

      {alerts}

      <Card>
        <header className="flex flex-col gap-3 border-b border-line px-5 py-4 md:flex-row md:items-start md:justify-between">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight">{t('Price history')}</h2>
            <p className="mt-0.5 text-[13px] text-muted">
              {chartTargets.length
                ? t('Dashed lines are your watching snipes. One fires when the price reaches it.')
                : t('Reflector oracle rounds, one every 5 minutes.')}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="w-56">
              <Select aria-label={t('Pair')} value={chartPair} onChange={(e) => setChartPair(e.target.value as Pair)} className="h-10 text-[14px]">
                {PAIRS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.id} · {countryName(p)}
                  </option>
                ))}
              </Select>
            </div>
            <Segmented<HistoryRange>
              value={range}
              onChange={setRange}
              options={[
                { value: '24h', label: '24h' },
                { value: '7d', label: '7d' },
              ]}
            />
          </div>
        </header>
        <div className="px-5 pt-4 pb-3">
          <RateChart
            pair={chartPair}
            range={range}
            points={history.points}
            current={chartRate}
            targets={chartTargets}
            loading={history.loading}
            error={history.error}
            height={240}
          />
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Markets"
          description="Live from the Reflector oracle. A snipe fires once its pair reaches the target."
          action={
            <Button size="sm" variant="primary" onClick={onNewSnipe}>
              {t('New snipe')}
            </Button>
          }
        />
        <ul className="-mb-px grid lg:grid-cols-2">
          {PAIRS.map((p) => {
            const r = rates[p.id];
            const rate = r?.value;
            const targets = watching.filter((s) => s.pair === p.id).map((s) => s.targetRate);
            const nearest = targets.length ? Math.min(...targets) : undefined;
            const gap = nearest !== undefined && rate ? ((nearest - rate) / rate) * 100 : undefined;
            return (
              <li key={p.id} className="flex min-w-0 items-center gap-4 border-b border-line px-5 py-4 lg:odd:border-r">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-raised text-[12px] font-semibold text-muted">
                  {p.id.split('/')[1]}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{p.id}</p>
                  <p className="truncate text-[13px] text-muted">
                    {r ? (
                      <a href={explorerContractUrl(r.contractId, r.network)} target="_blank" rel="noreferrer" className="hover:text-fg" title={r.contractId}>
                        {pairName(p)} · Reflector {r.network === 'mainnet' ? 'FX' : 'testnet'}
                        {r.source !== 'reflector' && <span className="text-warn"> · {r.source}</span>}
                      </a>
                    ) : (
                      pairName(p)
                    )}
                  </p>
                </div>
                <div className="text-right">
                  <p className="num text-[16px] font-semibold">
                    <span className="text-faint">{p.prefix}</span>
                    {formatRate(p.id, rate)}
                  </p>
                  <p className="num text-[12px] text-muted">
                    {gap === undefined ? (
                      t('No snipes')
                    ) : (
                      <>
                        {t('{n} watching', { n: targets.length })} · <span className={gap <= 0 ? 'text-positive' : ''}>{t('{pct} to target', { pct: formatPct(gap) })}</span>
                      </>
                    )}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}

export function PageTitle({ title, sub, action }: { title: string; sub?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-[28px] font-bold tracking-tight">{t(title)}</h1>
        {sub && <p className="mt-1 text-[14px] text-muted">{t(sub)}</p>}
      </div>
      {action}
    </div>
  );
}
