export type Pair = 'USD/PHP' | 'USD/TRY' | 'XLM/USD';

export type SnipeStatus = 'AWAITING_DEPOSIT' | 'WATCHING' | 'EXECUTING' | 'EXECUTED' | 'FAILED' | 'CANCELLED' | 'ALERTED';

export type Recipient =
  | { kind: 'stellar'; address: string }
  | { kind: 'bank'; bank: string; accountNumber: string; accountName: string };

export interface PayoutReceipt {
  provider: 'fystack' | 'stellar-testnet';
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

export interface Deposit {
  asset: 'XLM';
  amount: string;
  xlmUsd: number;
  destination: string;
  rail: 'fystack' | 'stellar-testnet';
  memo: string;
  pendingHash?: string;
  txHash?: string;
  explorerUrl?: string;
  confirmedAt?: string;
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
  idempotencyKey: string;
  sendBy?: string;
  floorRate?: number;
  editedAt?: string;
  // 'alert' only notifies the owner; nothing is deposited or sent
  kind?: 'send' | 'alert' | 'plan';
  // a monthly plan: one deposit, and each month a normal snipe with planId and month set
  plan?: { months: number; windowDays: number; cycle: number; startedAt?: string; nextStartAt?: string; shares?: string[] };
  planId?: string;
  month?: number;
  refundXlm?: string;
  createdRate?: number;
  triggeredBy?: 'oracle' | 'demo';
  triggerReason?: 'target' | 'deadline' | 'stop-loss';
  triggeredAt?: string;
  executedAt?: string;
  cancelledAt?: string;
  deposit?: Deposit;
  // set once a deposit is owed back
  refundKey?: string;
  refund?: PayoutReceipt;
  executedRate?: number;
  payout?: PayoutReceipt;
  error?: string;
}

export type SnipeDraft = Pick<Snipe, 'pair' | 'amount' | 'targetRate' | 'recipient' | 'sendBy' | 'floorRate' | 'kind'> & {
  months?: number;
  windowDays?: number;
};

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

export interface PricePoint {
  t: number; // unix seconds
  v: number;
}

export type HistoryRange = '24h' | '7d';
