export type Pair = 'USD/PHP' | 'USD/TRY' | 'XLM/USD';

export const PAIRS: Pair[] = ['USD/PHP', 'USD/TRY', 'XLM/USD'];

export type SnipeStatus =
  | 'AWAITING_DEPOSIT'
  | 'WATCHING' | 'EXECUTING' | 'EXECUTED' | 'FAILED' | 'CANCELLED'
  // a rate alert that went off; nothing was sent
  | 'ALERTED';

export type Recipient =
  | { kind: 'stellar'; address: string }
  | { kind: 'bank'; bank: string; accountNumber: string; accountName: string; qr?: string };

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
  // set while the money sits with the relay account on its way to a passkey wallet
  relayTxHash?: string;
  // set when the pesos couldn't be paid: the deposit goes home from the payout account instead
  fromPayoutAccount?: boolean;
}

// The last step of a QR Ph payout: our payout account pays Gaian on Stellar, Gaian pays the pesos.
export interface LocalPayout {
  provider: 'gaian';
  // PAYING until our Stellar payment lands, PROCESSING while Gaian has it
  status: 'PAYING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  startedAt: string;
  amount?: number; // pesos
  currency?: 'PHP';
  rate?: number;
  feeUsd?: number;
  usdc?: string;
  orderId?: string;
  // saved before the payment is sent, so it can never go out twice
  txHash?: string;
  // after this the network refuses the payment
  expiresAt?: string;
  explorerUrl?: string;
  doneAt?: string;
  error?: string;
}

// The user's own funds, sent from their wallet to the vault before the snipe goes live.
export type TriggerReason = 'target' | 'deadline' | 'stop-loss';

export interface Deposit {
  asset: 'XLM';
  amount: string; // 7 decimals, exactly what the signed payment must carry
  xlmUsd: number; // Reflector price used to size it
  destination: string; // the vault
  rail: PayoutProviderName; // which vault holds it, so a refund comes from the same place
  memo: string;
  // hash of a signed deposit we've submitted but not seen confirmed yet
  pendingHash?: string;
  pendingAt?: string;
  txHash?: string;
  explorerUrl?: string;
  confirmedAt?: string;
}

export interface PlanInfo {
  months: number;
  windowDays: number; // how long each month watches before sending at the market rate
  cycle: number; // months started so far
  startedAt?: string;
  nextStartAt?: string;
  shares?: string[]; // XLM per month, adding up to the deposit exactly
}

export interface Snipe {
  id: string;
  owner: string;
  // 'alert' only tells the owner when the rate gets there: no amount, deposit or payout.
  // Its recipient is the owner's own address, never paid.
  // 'plan' is a monthly remittance: one deposit for several months, and each month
  // it starts a normal snipe (planId set) that pays out of that month's share.
  // A plan itself never fires or pays.
  kind?: 'send' | 'alert' | 'plan';
  plan?: PlanInfo;
  planId?: string;
  month?: number; // 1-based, on a plan's monthly snipe
  // a cancelled plan only refunds the months it never started
  refundXlm?: string;
  pair: Pair;
  amount: number;
  targetRate: number;
  recipient: Recipient;
  status: SnipeStatus;
  createdAt: string;
  // generated at creation so retries of the same snipe can never pay twice
  idempotencyKey: string;
  // optional safety nets: send anyway once this time passes, or once the rate falls to the floor
  sendBy?: string;
  floorRate?: number;
  editedAt?: string;
  // the live rate when the snipe was made, so a payout can show what waiting was worth
  createdRate?: number;
  triggeredBy?: 'oracle' | 'demo';
  triggerReason?: TriggerReason;
  triggeredAt?: string;
  executedAt?: string;
  cancelledAt?: string;
  executedRate?: number;
  // hash of a signed-but-unconfirmed Stellar tx, so a crash mid-submit can be reconciled
  pendingTxHash?: string;
  // XLM a payout was priced at, saved before sending so a retry asks for the same amount
  quotedXlm?: string;
  payout?: PayoutReceipt;
  local?: LocalPayout;
  error?: string;
  failedAt?: string;
  // missing on alerts, which send nothing
  deposit?: Deposit;
  // set once money is owed back: the snipe was cancelled, or its payout was refused for good
  refundKey?: string;
  // a passkey wallet's refund goes through the relay account: the second transfer's hash,
  // saved before it's sent
  forwardTxHash?: string;
  forwardAt?: string;
  refund?: PayoutReceipt;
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
