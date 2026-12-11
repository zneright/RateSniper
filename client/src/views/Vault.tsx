import { useState, type ReactNode } from 'react';
import { RateChart } from '../components/RateChart';
import { Button, Card, CardHeader, Segmented } from '../components/ui';
import { useRateHistory } from '../hooks/useRateHistory';
import { PAIRS } from '../lib/pairs';
import { formatAmount, formatPct, formatRate, savingsOf } from '../lib/format';
import { explorerContractUrl } from '../lib/stellar';
import type { HistoryRange, Pair, RateMap, Snipe } from '../lib/types';

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="px-5 py-4">
      <p className="text-xs text-muted">{label}</p>
      <p className="num mt-1.5 text-2xl font-medium tracking-tight">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-faint">{sub}</p>}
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
  const watching = snipes.filter((s) => s.status === 'WATCHING');
  const executed = snipes.filter((s) => s.status === 'EXECUTED');
  const sent = executed.reduce((sum, s) => sum + s.amount, 0);
  const locked = watching.reduce((sum, s) => sum + s.amount, 0);
  const held = watching.reduce((sum, s) => sum + (s.deposit?.txHash ? Number(s.deposit.amount) : 0), 0);
  const [chartPair, setChartPair] = useState<Pair>('USD/PHP');
  const [range, setRange] = useState<HistoryRange>('24h');
  const history = useRateHistory(chartPair, range);
  const chartRate = rates[chartPair]?.value;
  const chartTargets = watching
    .filter((s) => s.pair === chartPair)
    .map((s) => s.targetRate)
    .sort((a, b) => Math.abs(a - (chartRate ?? a)) - Math.abs(b - (chartRate ?? b)))
    .slice(0, 3)
    .map((value, i) => ({ value, label: 'Snipe', active: i === 0 }));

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
      <div className="grid gap-6 lg:grid-cols-3">
        {account}

        <Card>
          <CardHeader title="Activity" />
          <div className="divide-y divide-line">
            <Stat label="Watching" value={count(watching.length)} sub={held > 0 ? `${formatAmount(locked)} USDC · ${formatAmount(held)} XLM in vault` : `${formatAmount(locked)} USDC queued`} />
            <Stat label="Executed" value={count(executed.length)} sub={`${formatAmount(sent)} USDC sent`} />
            <Stat
              label="Saved by waiting"
              value={savedText || '—'}
              sub={savedText ? 'vs the rate when each snipe was set' : 'Shows once a snipe pays out'}
            />
          </div>
        </Card>
      </div>

      {alerts}

      <Card>
        <header className="flex flex-col gap-3 border-b border-line px-5 py-4 md:flex-row md:items-start md:justify-between">
          <div>
            <h2 className="text-sm font-medium">Price history</h2>
            <p className="mt-0.5 text-[13px] text-muted">
              {chartTargets.length
                ? 'Dashed lines are your watching snipes. One fires when the price reaches it.'
                : 'Reflector oracle rounds, one every 5 minutes.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Segmented<Pair>
              value={chartPair}
              onChange={setChartPair}
              options={PAIRS.map((p) => ({ value: p.id, label: p.id }))}
            />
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
          description="Prices from the Reflector SEP-40 oracle. A snipe fires once its pair reaches the target."
          action={
            <Button size="sm" variant="primary" onClick={onNewSnipe}>
              New snipe
            </Button>
          }
        />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="px-5 py-2.5 font-normal">Pair</th>
                <th className="px-5 py-2.5 font-normal">Feed</th>
                <th className="px-5 py-2.5 text-right font-normal">Rate</th>
                <th className="px-5 py-2.5 text-right font-normal">Nearest target</th>
                <th className="px-5 py-2.5 text-right font-normal">Gap</th>
                <th className="px-5 py-2.5 text-right font-normal">Watching</th>
              </tr>
            </thead>
            <tbody>
              {PAIRS.map((p) => {
                const r = rates[p.id];
                const rate = r?.value;
                const targets = watching.filter((s) => s.pair === p.id).map((s) => s.targetRate);
                const nearest = targets.length ? Math.min(...targets) : undefined;
                const gap = nearest !== undefined && rate ? ((nearest - rate) / rate) * 100 : undefined;
                return (
                  <tr key={p.id} className="border-b border-line last:border-0">
                    <td className="px-5 py-3.5">
                      <div className="font-medium">{p.id}</div>
                      <div className="text-xs text-faint">{p.name}</div>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-muted">
                      {r ? (
                        <a
                          href={explorerContractUrl(r.contractId, r.network)}
                          target="_blank"
                          rel="noreferrer"
                          className="hover:text-fg"
                          title={r.contractId}
                        >
                          Reflector {r.network === 'mainnet' ? 'FX' : 'testnet'}
                          {r.source !== 'reflector' && <span className="text-warn"> · {r.source}</span>}
                        </a>
                      ) : (
                        <span className="text-faint">—</span>
                      )}
                    </td>
                    <td className="num px-5 py-3.5 text-right text-base font-medium">
                      <span className="text-faint">{p.prefix}</span>
                      {formatRate(p.id, rate)}
                    </td>
                    <td className="num px-5 py-3.5 text-right text-muted">{formatRate(p.id, nearest)}</td>
                    <td className="num px-5 py-3.5 text-right">
                      {gap === undefined ? (
                        <span className="text-faint">—</span>
                      ) : (
                        <span className={gap <= 0 ? 'text-positive' : 'text-muted'}>{formatPct(gap)}</span>
                      )}
                    </td>
                    <td className="num px-5 py-3.5 text-right text-muted">{targets.length}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
