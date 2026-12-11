import { config, fystackConfigured } from '../config.js';
import type { PayoutProviderName, PayoutReceipt, Snipe } from '../types.js';
import { getRate } from './reflector.js';
import { describe, sendPayment, settlementAddress, treasuryInfo, txSucceeded } from './treasury.js';

const explorerTx = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;

export interface PayoutHooks {
  // called with the tx hash right before broadcast (treasury rail only)
  onSigned?: (hash: string) => Promise<void>;
}

function activeProvider(): PayoutProviderName {
  if (config.payout.provider === 'stellar') return 'stellar-testnet';
  if (config.payout.provider === 'fystack') return 'fystack';
  return fystackConfigured ? 'fystack' : 'stellar-testnet';
}

async function destinationFor(snipe: Snipe) {
  return snipe.recipient.kind === 'stellar' ? snipe.recipient.address : settlementAddress();
}

const memoFor = (snipe: Snipe) => `RateSniper ${snipe.id.slice(0, 8)}`;

function bankNote(snipe: Snipe): string | undefined {
  if (snipe.recipient.kind !== 'bank') return undefined;
  const { bank, accountNumber } = snipe.recipient;
  return `Settled on Stellar to the off-ramp account. ${bank} ••${accountNumber.slice(-4)} payout is simulated in sandbox.`;
}

// ---- Fystack (MPC vault withdrawal) ----

type FystackModule = typeof import('@fystack/sdk');
let fystack: Promise<InstanceType<FystackModule['FystackSDK']>> | null = null;

function fystackSdk() {
  if (!fystack) {
    // imported lazily: the SDK drags in ethers + solana, no reason to load it unless configured
    fystack = import('@fystack/sdk').then(
      ({ FystackSDK, Environment }) =>
        new FystackSDK({
          credentials: { apiKey: config.fystack.apiKey, apiSecret: config.fystack.apiSecret },
          workspaceId: config.fystack.workspaceId,
          environment: config.fystack.environment === 'production' ? Environment.Production : Environment.Sandbox,
        }),
    );
  }
  return fystack;
}

const FYSTACK_FAILED = new Set(['FAILED', 'CANCELLED', 'DENIED_BY_POLICY']);

// Fystack said no for good (failed, cancelled, denied). Anything else is worth retrying.
export class PayoutRejectedError extends Error {}

// Fystack signs path + timestamp (seconds) and rejects a repeat as a replay, so
// two identical calls in one second fail. A second later the signature is fresh.
async function retryOnReplay<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (!/signature already used/i.test((err as Error)?.message ?? '')) throw err;
    await new Promise((r) => setTimeout(r, 1100));
    return fn();
  }
}

function fystackTxHash(w: { transaction?: { tx_hash?: string; hash?: string } }) {
  return w.transaction?.tx_hash || w.transaction?.hash;
}

async function payWithFystack(snipe: Snipe): Promise<PayoutReceipt> {
  // Fystack production only has STELLAR_MAINNET. This app moves test funds only.
  if (config.fystack.environment !== 'sandbox' || /MAINNET/i.test(config.fystack.network)) {
    throw new Error('Fystack is set to a mainnet network; RateSniper only pays out on Stellar testnet');
  }
  const sdk = await fystackSdk();
  const { walletId, assetId, asset, network } = config.fystack;
  const destination = await destinationFor(snipe);

  // Snipes are priced in USDC. If the Fystack wallet pays out in XLM (a testnet
  // wallet funded by Friendbot has no USDC), convert at the Reflector XLM/USD rate.
  const paysXlm = asset.toUpperCase() === 'XLM';
  const xlmUsd = paysXlm ? (await getRate('XLM/USD')).value : undefined;
  const amount = xlmUsd ? (snipe.amount / xlmUsd).toFixed(7) : snipe.amount.toFixed(2);

  // retrying is safe here: the idempotency key makes Fystack replay, not resend
  const res = await retryOnReplay(() => sdk.requestWithdrawal(
    walletId,
    {
      ...(assetId ? { assetId } : { asset, network }),
      amount,
      recipientAddress: destination,
      notes: memoFor(snipe),
    },
    // same key on every retry, so Fystack replays the first withdrawal instead of sending twice
    { idempotencyKey: snipe.idempotencyKey },
  ));

  let w = res.withdrawal;
  // a policy match passes through PENDING_APPROVAL for a moment, so keep polling;
  // a human approval won't come in seconds, so leave that one to the worker
  const waitsOnHuman = () => w.status === 'PENDING_APPROVAL' && !res.auto_approved;
  for (let i = 0; i < 8 && !fystackTxHash(w) && !FYSTACK_FAILED.has(w.status) && !waitsOnHuman(); i++) {
    await new Promise((r) => setTimeout(r, 2500));
    const id = w.id;
    w = await retryOnReplay(() => sdk.getWithdrawalStatus(walletId, id));
  }

  if (FYSTACK_FAILED.has(w.status)) throw new Error(`Fystack withdrawal ${w.status}: ${w.error_reason ?? 'no reason given'}`);

  const hash = fystackTxHash(w);
  return {
    provider: 'fystack',
    status: hash ? 'SUCCESS' : 'PENDING',
    idempotencyKey: snipe.idempotencyKey,
    reference: w.id,
    asset,
    amount,
    destination,
    txHash: hash,
    explorerUrl: hash ? explorerTx(hash) : undefined,
    note: hash
      ? [xlmUsd ? `Sent as XLM at ${xlmUsd.toFixed(4)} USD (Reflector)` : '', bankNote(snipe) ?? '']
          .filter(Boolean)
          .join('. ') || undefined
      : `Waiting on Fystack (${w.status}${res.auto_approved ? '' : ', needs approval'})`,
  };
}

// ---- testnet treasury ----

async function payWithTreasury(snipe: Snipe, hooks: PayoutHooks): Promise<PayoutReceipt> {
  const destination = await destinationFor(snipe);

  // crash recovery: we signed this one before, see if it landed
  if (snipe.pendingTxHash && (await txSucceeded(snipe.pendingTxHash)) === true) {
    return treasuryReceipt(snipe, destination, snipe.pendingTxHash, '—', 'XLM', 'Recovered after restart');
  }

  const xlm = await getRate('XLM/USD');
  const result = await sendPayment({
    destination,
    usdcAmount: snipe.amount,
    xlmUsd: xlm.value,
    memo: memoFor(snipe),
    onSigned: hooks.onSigned,
  });

  const notes = [
    result.asset === 'XLM' ? `Sent as XLM at ${xlm.value.toFixed(4)} USD (Reflector), treasury holds no testnet USDC` : '',
    result.createdAccount ? 'Recipient account was created by this payment' : '',
    bankNote(snipe) ?? '',
  ].filter(Boolean);

  return treasuryReceipt(snipe, destination, result.hash, result.amount, result.asset, notes.join('. '));
}

function treasuryReceipt(
  snipe: Snipe,
  destination: string,
  hash: string,
  amount: string,
  asset: string,
  note: string,
): PayoutReceipt {
  return {
    provider: 'stellar-testnet',
    status: 'SUCCESS',
    idempotencyKey: snipe.idempotencyKey,
    reference: hash.slice(0, 12),
    asset,
    amount,
    destination,
    txHash: hash,
    explorerUrl: explorerTx(hash),
    note: note || undefined,
  };
}

// ---- public ----

export async function executePayout(snipe: Snipe, hooks: PayoutHooks = {}): Promise<PayoutReceipt> {
  if (activeProvider() === 'stellar-testnet') return payWithTreasury(snipe, hooks);

  try {
    return await payWithFystack(snipe);
  } catch (err) {
    if (config.payout.provider === 'fystack') throw err;
    // auto mode: keep the demo alive, but say what happened
    console.warn(`[payout] fystack failed for ${snipe.id}, using testnet treasury:`, describe(err));
    const receipt = await payWithTreasury(snipe, hooks);
    return { ...receipt, note: [`Fystack error: ${describe(err)}`, receipt.note].filter(Boolean).join('. ') };
  }
}

// Fystack withdrawals can sit in PENDING for a while; the worker calls this to finish them.
export async function refreshPendingPayout(snipe: Snipe): Promise<PayoutReceipt | null> {
  const p = snipe.payout;
  if (!p || p.status !== 'PENDING' || p.provider !== 'fystack') return null;

  const sdk = await fystackSdk();
  const w = await retryOnReplay(() => sdk.getWithdrawalStatus(config.fystack.walletId, p.reference));
  if (FYSTACK_FAILED.has(w.status)) {
    throw new PayoutRejectedError(`Fystack withdrawal ${w.status}: ${w.error_reason ?? 'no reason given'}`);
  }

  const hash = fystackTxHash(w);
  if (!hash) return null;
  return { ...p, status: 'SUCCESS', txHash: hash, explorerUrl: explorerTx(hash), note: bankNote(snipe) };
}

export async function payoutInfo() {
  const provider = activeProvider();
  const info: Record<string, unknown> = { provider, mode: config.payout.provider, fystackConfigured };
  if (provider === 'stellar-testnet' || config.payout.provider === 'auto') {
    try {
      Object.assign(info, { treasury: await treasuryInfo() });
    } catch (err) {
      info.treasuryError = describe(err);
    }
  }
  if (provider === 'fystack') {
    Object.assign(info, { fystack: { environment: config.fystack.environment, asset: config.fystack.asset, network: config.fystack.network } });
  }
  return info;
}
