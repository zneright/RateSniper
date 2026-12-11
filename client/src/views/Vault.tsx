import type { ReactNode } from 'react';
import { Button, Card, CardHeader } from '../components/ui';
import { PAIRS } from '../lib/pairs';
import { formatAmount, formatPct, formatRate } from '../lib/format';
import { explorerContractUrl } from '../lib/stellar';
import type { RateMap, Snipe } from '../lib/types';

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
  rates,
  snipes,
  loading,
  onNewSnipe,
}: {
  account: ReactNode;
  rates: RateMap;
  snipes: Snipe[];
  loading?: boolean;
  onNewSnipe: () => void;
}) {
  const watching = snipes.filter((s) => s.status === 'WATCHING');
  const executed = snipes.filter((s) => s.status === 'EXECUTED');
  const sent = executed.reduce((sum, s) => sum + s.amount, 0);
  const locked = watching.reduce((sum, s) => sum + s.amount, 0);
  const count = (n: number) => (loading && snipes.length === 0 ? '—' : String(n));

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-3">
        {account}

        <Card>
          <CardHeader title="Activity" />
          <div className="divide-y divide-line">
            <Stat label="Watching" value={count(watching.length)} sub={`${formatAmount(locked)} USDC queued`} />
            <Stat label="Executed" value={count(executed.length)} sub={`${formatAmount(sent)} USDC sent`} />
          </div>
        </Card>
      </div>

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
