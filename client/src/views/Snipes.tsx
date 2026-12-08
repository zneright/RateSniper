import { useMemo, useState } from 'react';
import { Button, Card, CardHeader, Segmented, StatusBadge } from '../components/ui';
import { describeRecipient, formatAmount, formatDateTime, formatRate, timeAgo } from '../lib/format';
import type { Snipe } from '../lib/types';

type Filter = 'all' | 'watching' | 'executed';

export function Snipes({
  snipes,
  pending,
  onSimulate,
  onNewSnipe,
}: {
  snipes: Snipe[];
  pending: string | null;
  onSimulate: (id: string) => void;
  onNewSnipe: () => void;
}) {
  const [filter, setFilter] = useState<Filter>('all');

  const sorted = useMemo(
    () => [...snipes].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [snipes],
  );
  const rows = sorted.filter((s) =>
    filter === 'all' ? true : filter === 'watching' ? s.status === 'WATCHING' : s.status !== 'WATCHING',
  );
  const nextUp = sorted.find((s) => s.status === 'WATCHING');
  const watchingCount = snipes.filter((s) => s.status === 'WATCHING').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-lg border border-line bg-surface px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="flex items-center gap-2 text-sm font-medium">
            Demo mode
            <span className="rounded border border-line-strong px-1.5 py-px font-mono text-[10px] text-muted">JUDGES</span>
          </p>
          <p className="mt-0.5 text-[13px] text-muted">
            {nextUp
              ? `Forces the newest watching snipe (${nextUp.pair} ≥ ${formatRate(nextUp.pair, nextUp.targetRate)}) to execute now.`
              : 'Create a snipe first, then force it to execute here without waiting for the market.'}
          </p>
        </div>
        <Button
          variant="primary"
          disabled={!nextUp || pending !== null}
          loading={pending !== null && pending === nextUp?.id}
          onClick={() => nextUp && onSimulate(nextUp.id)}
        >
          Simulate rate hit
        </Button>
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

        {rows.length === 0 ? (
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
            <table className="w-full min-w-[760px] text-sm">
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
                  <tr key={s.id} className="border-b border-line last:border-0 hover:bg-raised/50">
                    <td className="num px-5 py-3.5 whitespace-nowrap text-muted">{formatDateTime(s.createdAt)}</td>
                    <td className="px-5 py-3.5 whitespace-nowrap">
                      <span className="text-muted">{s.pair}</span>{' '}
                      <span className="num font-medium">≥ {formatRate(s.pair, s.targetRate)}</span>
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
                    <td className="px-5 py-3.5 whitespace-nowrap text-[13px] text-muted">
                      {s.status === 'EXECUTED' && s.executedAt ? (
                        <span title={formatDateTime(s.executedAt)}>
                          @ <span className="num text-fg">{formatRate(s.pair, s.executedRate)}</span> ·{' '}
                          {timeAgo(s.executedAt)}
                        </span>
                      ) : s.status === 'FAILED' ? (
                        <span className="text-negative">{s.error ?? 'Payout failed'}</span>
                      ) : (
                        <span className="text-faint">—</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {s.status === 'WATCHING' && (
                        <Button
                          size="sm"
                          variant="ghost"
                          loading={pending === s.id}
                          disabled={pending !== null}
                          onClick={() => onSimulate(s.id)}
                        >
                          Simulate
                        </Button>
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
