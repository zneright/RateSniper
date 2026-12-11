export type Pair = 'USD/PHP' | 'USD/TRY' | 'XLM/USD';

export const PAIRS: Pair[] = ['USD/PHP', 'USD/TRY', 'XLM/USD'];

export type SnipeStatus = 'WATCHING' | 'EXECUTING' | 'EXECUTED' | 'FAILED' | 'CANCELLED';

export type Recipient =
  | { kind: 'stellar'; address: string }
  | { kind: 'bank'; bank: string; accountNumber: string; accountName: string };

export type PayoutProviderName = 'fystack' | 'stellar-testnet';

export interface PayoutReceipt {
  provider: PayoutProviderName;
  status: 'SUCCESS' | 'PENDING';
  idempotencyKey: string;
  reference: string;
  asset: string;
  amount: string;
  destination: string;
  txHash?: string;
  explorerUrl?: string;
  note?: string;
}

export interface Snipe {
  id: string;
  owner: string;
  pair: Pair;
  amount: number;
  targetRate: number;
  recipient: Recipient;
  status: SnipeStatus;
  createdAt: string;
  // generated at creation so retries of the same snipe can never pay twice
  idempotencyKey: string;
  triggeredBy?: 'oracle' | 'demo';
  triggeredAt?: string;
  executedAt?: string;
  cancelledAt?: string;
  executedRate?: number;
  // hash of a signed-but-unconfirmed Stellar tx, so a crash mid-submit can be reconciled
  pendingTxHash?: string;
  payout?: PayoutReceipt;
  error?: string;
}

export type RateSource = 'reflector' | 'cache' | 'fallback';

export interface Rate {
  pair: Pair;
  value: number;
  source: RateSource;
  network: 'testnet' | 'mainnet';
  contractId: string;
  // when Reflector recorded the price (it updates every 5 minutes)
  oracleTime: string | null;
  fetchedAt: string;
}

export interface RatesSnapshot {
  rates: Rate[];
  updatedAt: string;
  stale: boolean;
}
