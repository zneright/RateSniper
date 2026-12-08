import { PAIRS } from '../lib/pairs';
import { formatRate, formatTime } from '../lib/format';
import type { Pair, Rate } from '../lib/types';
import type { RateSource } from '../hooks/useRates';

const SOURCE_LABEL: Record<RateSource, string> = {
  indicative: 'Indicative',
  oracle: 'Reflector',
  cached: 'Cached',
};

export function RateStrip({
  rates,
  source,
  updatedAt,
}: {
  rates: Record<Pair, Rate>;
  source: RateSource;
  updatedAt: string;
}) {
  return (
    <div className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-6xl items-stretch overflow-x-auto px-4 sm:px-6">
        {PAIRS.map((p) => (
          <div key={p.id} className="flex shrink-0 items-baseline gap-3 border-r border-line py-2.5 pr-6 pl-0 [&+&]:pl-6">
            <span className="text-xs font-medium text-muted">{p.id}</span>
            <span className="num text-sm font-medium">{formatRate(p.id, rates[p.id]?.value)}</span>
          </div>
        ))}
        <div className="ml-auto flex shrink-0 items-center gap-2 pl-6 text-xs text-faint">
          <span>{SOURCE_LABEL[source]}</span>
          <span className="num">{formatTime(updatedAt)}</span>
        </div>
      </div>
    </div>
  );
}
