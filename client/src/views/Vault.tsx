import { Button, Card, CardHeader } from '../components/ui';
import { PAIRS } from '../lib/pairs';
import { formatAmount, formatPct, formatRate } from '../lib/format';
import type { Pair, Rate, Snipe } from '../lib/types';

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
  rates,
  snipes,
  onNewSnipe,
}: {
  rates: Record<Pair, Rate>;
  snipes: Snipe[];
  onNewSnipe: () => void;
}) {
  const watching = snipes.filter((s) => s.status === 'WATCHING');
  const executed = snipes.filter((s) => s.status === 'EXECUTED');
  const sent = executed.reduce((sum, s) => sum + s.amount, 0);
  const locked = watching.reduce((sum, s) => sum + s.amount, 0);

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Stellar account" description="Seedless wallet on Stellar testnet" />
          <div className="px-5 py-5">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-dashed border-line-strong px-4 py-4">
              <div>
                <p className="text-sm">Not connected</p>
                <p className="mt-0.5 text-[13px] text-muted">
                  Sign in with email or Google to get a Stellar address. No seed phrase, no extension.
                </p>
              </div>
              <Button size="sm" disabled>
                Sign in
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-2 border-t border-line">
            <div className="border-r border-line">
              <Stat label="XLM" value="—" sub="Native balance" />
            </div>
            <Stat label="USDC" value="—" sub="Testnet USDC" />
          </div>
        </Card>

        <Card>
          <CardHeader title="Activity" />
          <div className="divide-y divide-line">
            <Stat label="Watching" value={String(watching.length)} sub={`${formatAmount(locked)} USDC queued`} />
            <Stat label="Executed" value={String(executed.length)} sub={`${formatAmount(sent)} USDC sent`} />
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Markets"
          description="Each snipe fires once its pair reaches the target rate."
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
                <th className="px-5 py-2.5 text-right font-normal">Rate</th>
                <th className="px-5 py-2.5 text-right font-normal">Nearest target</th>
                <th className="px-5 py-2.5 text-right font-normal">Gap</th>
                <th className="px-5 py-2.5 text-right font-normal">Watching</th>
              </tr>
            </thead>
            <tbody>
              {PAIRS.map((p) => {
                const rate = rates[p.id]?.value;
                const targets = watching.filter((s) => s.pair === p.id).map((s) => s.targetRate);
                const nearest = targets.length ? Math.min(...targets) : undefined;
                const gap = nearest !== undefined && rate ? ((nearest - rate) / rate) * 100 : undefined;
                return (
                  <tr key={p.id} className="border-b border-line last:border-0">
                    <td className="px-5 py-3.5">
                      <div className="font-medium">{p.id}</div>
                      <div className="text-xs text-faint">{p.name}</div>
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
