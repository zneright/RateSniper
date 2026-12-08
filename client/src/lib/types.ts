export type Pair = 'USD/PHP' | 'USD/TRY' | 'XLM/USD';

export type SnipeStatus = 'WATCHING' | 'EXECUTED' | 'FAILED';

export type Recipient =
  | { kind: 'stellar'; address: string }
  | { kind: 'bank'; bank: string; accountNumber: string; accountName: string };

export interface Snipe {
  id: string;
  owner: string;
  pair: Pair;
  amount: number;
  targetRate: number;
  recipient: Recipient;
  status: SnipeStatus;
  createdAt: string;
  executedAt?: string;
  executedRate?: number;
  txHash?: string;
  payoutRef?: string;
  error?: string;
}

export type SnipeDraft = Pick<Snipe, 'pair' | 'amount' | 'targetRate' | 'recipient'>;

export type RateSource = 'reflector' | 'cache' | 'fallback';

export interface Rate {
  pair: Pair;
  value: number;
  source: RateSource;
  network: 'testnet' | 'mainnet';
  contractId: string;
  oracleTime: string | null;
  fetchedAt: string;
}

export type RateMap = Partial<Record<Pair, Rate>>;

export interface RatesSnapshot {
  rates: Rate[];
  updatedAt: string;
  stale: boolean;
}
