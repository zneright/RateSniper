import { useMemo, useState } from 'react';
import { PAIRS } from '../lib/pairs';
import type { Pair, Rate } from '../lib/types';

export type RateSource = 'indicative' | 'oracle' | 'cached';

// Static indicative rates for now; the Reflector feed replaces this.
export function useRates() {
  const [updatedAt] = useState(() => new Date().toISOString());

  const rates = useMemo(() => {
    const map = {} as Record<Pair, Rate>;
    for (const p of PAIRS) {
      map[p.id] = { pair: p.id, value: p.indicative, updatedAt };
    }
    return map;
  }, [updatedAt]);

  return { rates, source: 'indicative' as RateSource, updatedAt, loading: false };
}
