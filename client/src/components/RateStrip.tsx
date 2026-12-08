import type { FeedStatus } from '../hooks/useRates';
import { formatRate, formatTime } from '../lib/format';
import { PAIRS } from '../lib/pairs';
import type { RateMap } from '../lib/types';
import { Spinner, cx } from './ui';

const STATUS: Record<FeedStatus, { dot: string; label: string; title: string }> = {
  loading: { dot: 'bg-faint', label: 'Reflector', title: 'Loading oracle prices' },
  live: { dot: 'bg-positive', label: 'Reflector Oracle', title: 'Live SEP-40 prices from Reflector' },
  stale: {
    dot: 'bg-warn',
    label: 'Reflector · cached',
    title: "Some feeds didn't answer, showing the last good price",
  },
  offline: { dot: 'bg-negative', label: 'Rates offline', title: "Can't reach the RateSniper server" },
};

export function RateStrip({
  rates,
  status,
  oracleTime,
}: {
  rates: RateMap;
  status: FeedStatus;
  oracleTime: string | null;
}) {
  const s = STATUS[status];

  return (
    <div className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-6xl items-stretch overflow-x-auto px-4 sm:px-6">
        {PAIRS.map((p) => {
          const r = rates[p.id];
          return (
            <div
              key={p.id}
              className="flex shrink-0 items-baseline gap-3 border-r border-line py-2.5 pr-6 pl-0 [&+&]:pl-6"
              title={r ? `${r.source === 'reflector' ? 'Reflector' : r.source} · ${r.network}` : undefined}
            >
              <span className="text-xs font-medium text-muted">{p.id}</span>
              <span className={cx('num text-sm font-medium', r && r.source !== 'reflector' && 'text-muted')}>
                {formatRate(p.id, r?.value)}
              </span>
            </div>
          );
        })}
        <div className="ml-auto flex shrink-0 items-center gap-2 pl-6 text-xs text-muted" title={s.title}>
          {status === 'loading' ? <Spinner className="size-2.5" /> : <span className={cx('size-1.5 rounded-full', s.dot)} />}
          <span>{s.label}</span>
          {oracleTime && <span className="num text-faint">{formatTime(oracleTime)}</span>}
        </div>
      </div>
    </div>
  );
}
