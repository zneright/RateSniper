import type { Pair } from './types';

export interface PairInfo {
  id: Pair;
  base: string;
  quote: string;
  name: string;
  decimals: number;
  prefix: string;
  banks: string[];
}

export const PAIRS: PairInfo[] = [
  {
    id: 'USD/PHP',
    base: 'USD',
    quote: 'PHP',
    name: 'US Dollar → Philippine Peso',
    decimals: 3,
    prefix: '₱',
    banks: ['GCash', 'Maya', 'BDO', 'BPI', 'UnionBank', 'InstaPay QR'],
  },
  {
    id: 'USD/TRY',
    base: 'USD',
    quote: 'TRY',
    name: 'US Dollar → Turkish Lira',
    decimals: 4,
    prefix: '₺',
    banks: ['Ziraat', 'Garanti BBVA', 'İş Bankası', 'Papara', 'TR QR'],
  },
  {
    id: 'XLM/USD',
    base: 'XLM',
    quote: 'USD',
    name: 'Stellar Lumens → US Dollar',
    decimals: 4,
    prefix: '$',
    banks: ['US ACH', 'Wire'],
  },
];

export const PAIR_BY_ID: Record<Pair, PairInfo> = Object.fromEntries(
  PAIRS.map((p) => [p.id, p]),
) as Record<Pair, PairInfo>;
