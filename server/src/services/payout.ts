import { config, fystackConfigured, gaianConfigured } from '../config.js';
import type { PayoutProviderName, PayoutReceipt, Snipe } from '../types.js';
import { getRate } from './reflector.js';
import { moveOut } from './escrow.js';
import { isPasskeyWallet, relayAddress } from './passkey.js';
import { maskAccount } from './qr.js';
import { describe, sendPayment, settlementAddress, settlementKey, treasuryInfo, txSucceeded } from './treasury.js';

export const explorerTx = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;

export interface PayoutHooks {
  // called with the tx hash right before broadcast (treasury rail only)
  onSigned?: (hash: string) => Promise<void>;
  // called with the XLM amount before asking Fystack to send it
  onQuoted?: (xlm: string) => Promise<void>;
}

// One outgoing transfer from the vault, whatever it's for.
interface Transfer {
  destination: string;
  usdc: number;
  // set when the exact XLM is known: a user's deposit being paid out or refunded
  fixedXlm?: string;
  memo: string;
  idempotencyKey: string;
  pendingTxHash?: string;
  // the amount an earlier, interrupted attempt already asked Fystack for
  quotedXlm?: string;
  note?: string;
}

export function activeProvider(): PayoutProviderName {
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
  // Gaian takes it from here and reports on its own
  if (snipe.recipient.qr && gaianConfigured) return undefined;
  const { bank, accountNumber } = snipe.recipient;
  return `Settled on Stellar to the off-ramp account. ${bank} ${maskAccount(accountNumber)} payout is simulated in sandbox.`;
}

const joinNotes = (...notes: unknown[]) => notes.filter((n): n is string => typeof n === 'string' && n !== '').join('. ') || undefined;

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

// True when nobody told us no: a network error, a timeout, a 5xx. The transfer may
// still have gone through, so it has to be asked about again, not written off.
export function outcomeUnknown(err: unknown) {
  if (err instanceof PayoutRejectedError) return false;
  const e = err as { statusCode?: number; status?: number; response?: { status?: number } };
  const status = e.statusCode ?? e.status ?? e.response?.status;
  return typeof status !== 'number' || status >= 500 || status === 429;
}

// Proof that a payout never went out, which is what a refund needs. Fystack looks the
// idempotency key up before it validates, and returns the first withdrawal if there is
// one, so a 400 means no earlier try got through either. Horizon's 400 is just as final.
// Anything else (bad credentials, rate limit, reused key) proves nothing.
export function neverSent(err: unknown) {
  if (err instanceof PayoutRejectedError) return true;
  const { statusCode, status, message } = err as { statusCode?: number; status?: number; message?: string };
  return (statusCode ?? status) === 400 && !/signature|timestamp/i.test(message ?? '');
}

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

const FYSTACK_API = {
  sandbox: 'https://api.enterprise-sandbox.fystack.io/api/v1',
  production: 'https://api.fystack.io/api/v1',
};

// Reads that the SDK doesn't have for Stellar yet.
async function fystackGet(path: string) {
  const { computeHMAC } = await import('@fystack/sdk');
  const { apiKey, apiSecret, environment } = config.fystack;
  const url = `${FYSTACK_API[environment]}${path}`;
  const timestamp = String(Math.floor(Date.now() / 1000));
  const sign = btoa(await computeHMAC(apiSecret, { method: 'GET', path: new URL(url).pathname, timestamp, body: '' }));
  const res = await fetch(url, { headers: { 'ACCESS-API-KEY': apiKey, 'ACCESS-TIMESTAMP': timestamp, 'ACCESS-SIGN': sign }, signal: AbortSignal.timeout(10_000) });
  const body = (await res.json().catch(() => null)) as { data?: unknown; message?: string } | null;
  if (!res.ok) throw new Error(`Fystack didn't answer (HTTP ${res.status} ${body?.message ?? ''})`);
  return body?.data;
}

// The XLM Fystack says this wallet can send.
export async function fystackSpendable(): Promise<number> {
  const { walletId, network } = config.fystack;
  const rows = (await retryOnReplay(() => fystackGet(`/wallets/${walletId}/balances`))) as { network_code?: string; symbol?: string; available_balance?: string }[];
  const row = Array.isArray(rows) ? rows.find((b) => b.network_code === network && b.symbol === 'XLM') : undefined;
  const xlm = Number(row?.available_balance);
  if (!Number.isFinite(xlm)) throw new Error("Fystack didn't say what this wallet holds");
  return xlm;
}

let fystackAddress: Promise<string> | null = null;

// The SDK's deposit-address helper doesn't know Stellar yet, so ask the REST API by asset.
export function fystackVaultAddress(): Promise<string> {
  if (!fystackAddress) {
    fystackAddress = (async () => {
      const { walletId, assetId } = config.fystack;
      if (!assetId) throw new Error('Set FYSTACK_ASSET_ID (or VAULT_ADDRESS) so deposits know where to go');
      const got = (await retryOnReplay(() => fystackGet(`/wallets/${walletId}/deposit-address?asset_id=${assetId}`))) as { address?: string } | undefined;
      const address = got?.address;
      if (!address?.startsWith('G')) throw new Error("Couldn't get the Fystack vault address");
      return address;
    })().catch((err) => {
      fystackAddress = null;
      throw err;
    });
  }
  return fystackAddress;
}

async function fystackSend(t: Transfer, hooks: PayoutHooks): Promise<PayoutReceipt> {
  // Fystack production only has STELLAR_MAINNET. This app moves test funds only.
  if (config.fystack.environment !== 'sandbox' || /MAINNET/i.test(config.fystack.network)) {
    throw new Error('Fystack is set to a mainnet network; RateSniper only pays out on Stellar testnet');
  }
  const sdk = await fystackSdk();
  const { walletId, assetId, asset, network } = config.fystack;

  // Snipes are priced in USDC. A Friendbot-funded wallet only has XLM, so pay the
  // XLM equivalent at the Reflector price, or the exact XLM the user deposited.
  const paysXlm = asset.toUpperCase() === 'XLM';
  if (t.fixedXlm && !paysXlm) throw new Error('This snipe was funded in XLM; set FYSTACK_ASSET=XLM to pay it out');
  const xlmUsd = paysXlm && !t.fixedXlm && !t.quotedXlm ? (await getRate('XLM/USD')).value : undefined;
  const amount = t.fixedXlm ?? t.quotedXlm ?? (xlmUsd ? (t.usdc / xlmUsd).toFixed(7) : t.usdc.toFixed(2));

  // Fystack refuses a reused key if the amount changed, so a live-priced one is saved first
  if (xlmUsd) await hooks.onQuoted?.(amount);

  // same key on every retry, so Fystack replays the first withdrawal instead of sending twice
  const res = await retryOnReplay(() =>
    sdk.requestWithdrawal(
      walletId,
      { ...(assetId ? { assetId } : { asset, network }), amount, recipientAddress: t.destination, notes: t.memo },
      { idempotencyKey: t.idempotencyKey },
    ),
  );

  let w = res.withdrawal;
  // a policy match passes through PENDING_APPROVAL for a moment, so keep polling;
  // a human approval won't come in seconds, so leave that one to the worker
  const waitsOnHuman = () => w.status === 'PENDING_APPROVAL' && !res.auto_approved;
  for (let i = 0; i < 8 && !fystackTxHash(w) && !FYSTACK_FAILED.has(w.status) && !waitsOnHuman(); i++) {
    await new Promise((r) => setTimeout(r, 2500));
    const id = w.id;
    try {
      w = await retryOnReplay(() => sdk.getWithdrawalStatus(walletId, id));
    } catch (err) {
      // the withdrawal exists, so a failed status check is not a failed payout; the worker follows up
      console.warn(`[payout] couldn't check withdrawal ${id}:`, describe(err));
      break;
    }
  }

  if (FYSTACK_FAILED.has(w.status)) throw new PayoutRejectedError(`Fystack withdrawal ${w.status}: ${w.error_reason ?? 'no reason given'}`);

  const hash = fystackTxHash(w);
  return {
    provider: 'fystack',
    status: hash ? 'SUCCESS' : 'PENDING',
    idempotencyKey: t.idempotencyKey,
    reference: w.id,
    asset: paysXlm ? 'XLM' : asset,
    amount,
    destination: t.destination,
    txHash: hash,
    explorerUrl: hash ? explorerTx(hash) : undefined,
    note: hash
      ? joinNotes(xlmUsd && `Sent as XLM at ${xlmUsd.toFixed(4)} USD (Reflector)`, t.note)
      : `Waiting on Fystack (${w.status}${res.auto_approved ? '' : ', needs approval'})`,
  };
}

// ---- testnet treasury ----

async function treasurySend(t: Transfer, hooks: PayoutHooks): Promise<PayoutReceipt> {
  const xlm = t.fixedXlm ? undefined : await getRate('XLM/USD');
  const result = await sendPayment({
    destination: t.destination,
    usdcAmount: t.usdc,
    xlmUsd: xlm?.value ?? 1,
    fixedXlm: t.fixedXlm,
    memo: t.memo,
    onSigned: hooks.onSigned,
  });

  return treasuryReceipt(
    t,
    result.hash,
    result.amount,
    result.asset,
    joinNotes(
      xlm && result.asset === 'XLM' && `Sent as XLM at ${xlm.value.toFixed(4)} USD (Reflector), treasury holds no testnet USDC`,
      result.createdAccount && 'Recipient account was created by this payment',
      t.note,
    ),
  );
}

function treasuryReceipt(t: Transfer, hash: string, amount: string, asset: string, note?: string): PayoutReceipt {
  return {
    provider: 'stellar-testnet',
    status: 'SUCCESS',
    idempotencyKey: t.idempotencyKey,
    reference: hash.slice(0, 12),
    asset,
    amount,
    destination: t.destination,
    txHash: hash,
    explorerUrl: explorerTx(hash),
    note,
  };
}

async function send(t: Transfer, rail: PayoutProviderName, hooks: PayoutHooks): Promise<PayoutReceipt> {
  // crash recovery: the treasury signed this one before, so see if it landed. This comes
  // before either rail, because the treasury may have been standing in for Fystack.
  if (t.pendingTxHash && (await txSucceeded(t.pendingTxHash)) === true) {
    return treasuryReceipt(t, t.pendingTxHash, t.fixedXlm ?? '—', 'XLM', 'Recovered after restart');
  }
  if (rail === 'stellar-testnet') return treasurySend(t, hooks);

  try {
    return await fystackSend(t, hooks);
  } catch (err) {
    // a deposit sitting in Fystack can only come back out of Fystack
    if (config.payout.provider === 'fystack' || t.fixedXlm) throw err;
    // an interrupted attempt may already have gone out; the treasury would pay it again
    if (t.quotedXlm && !t.pendingTxHash) throw err;
    // auto mode: keep the demo alive, but say what happened
    console.warn('[payout] fystack failed, using testnet treasury:', describe(err));
    const receipt = await treasurySend(t, hooks);
    return { ...receipt, note: joinNotes(`Fystack error: ${describe(err)}`, receipt.note) };
  }
}

// ---- public ----

export async function executePayout(snipe: Snipe, hooks: PayoutHooks = {}): Promise<PayoutReceipt> {
  // the last door before the vault: no deposit that landed, no payout
  const funded = snipe.deposit?.txHash ? snipe.deposit : undefined;
  if (!funded) throw new PayoutRejectedError('This snipe was never funded');
  if (funded.escrow && !funded.escrow.released) {
    // asked before anything moves, so a no leaves the money in the contract and it goes home from there
    if (!funded.escrow.sent && (await fystackSpendable()) < Number(funded.amount)) throw new PayoutRejectedError("Fystack can't pay this much right now");
    const out = await moveOut(snipe.id, 'release', funded.amount);
    if (out.kind === 'refund') throw new PayoutRejectedError('This deposit already went back to its sender');
  }
  return send(
    {
      destination: await destinationFor(snipe),
      usdc: snipe.amount,
      fixedXlm: funded.amount,
      memo: memoFor(snipe),
      idempotencyKey: snipe.idempotencyKey,
      pendingTxHash: snipe.pendingTxHash,
      quotedXlm: snipe.quotedXlm,
      note: joinNotes('Paid from your deposit', bankNote(snipe)),
    },
    funded.rail,
    hooks,
  );
}

// Sends a cancelled or refused snipe's deposit back to the wallet it came from.
export async function executeRefund(snipe: Snipe, hooks: PayoutHooks = {}): Promise<PayoutReceipt> {
  const d = snipe.deposit;
  if (!d?.txHash) throw new Error('Nothing to refund, this snipe was never funded');
  if (!snipe.refundKey) throw new Error('Refund key missing');
  const amount = snipe.refundXlm ?? d.amount;
  if (d.escrow && !d.escrow.released) {
    const out = await moveOut(snipe.id, 'refund', amount);
    // straight to the sender, whichever wallet they have. A release that got through first is
    // Fystack's money now, so that one goes back the usual way below
    if (out.kind === 'refund') {
      return {
        provider: 'stellar-testnet',
        status: 'SUCCESS',
        idempotencyKey: snipe.refundKey,
        reference: out.hash.slice(0, 12),
        asset: 'XLM',
        amount,
        destination: snipe.owner,
        txHash: out.hash,
        explorerUrl: explorerTx(out.hash),
        note: 'Deposit returned',
      };
    }
  }
  return send(
    {
      // Fystack only pays G… addresses, so a passkey wallet's refund goes by way of the relay
      destination: isPasskeyWallet(snipe.owner) ? await relayAddress() : snipe.owner,
      usdc: snipe.amount,
      fixedXlm: amount,
      memo: `Refund ${snipe.id.slice(0, 8)}`,
      idempotencyKey: snipe.refundKey,
      pendingTxHash: snipe.pendingTxHash,
      note: 'Deposit returned',
    },
    d.rail,
    hooks,
  );
}

// Fystack withdrawals can sit in PENDING for a while; the worker calls this to finish them.
export async function refreshPendingPayout(snipe: Snipe, receipt = snipe.payout): Promise<PayoutReceipt | null> {
  const p = receipt;
  if (!p || p.status !== 'PENDING' || p.provider !== 'fystack') return null;

  const sdk = await fystackSdk();
  const w = await retryOnReplay(() => sdk.getWithdrawalStatus(config.fystack.walletId, p.reference));
  if (FYSTACK_FAILED.has(w.status)) {
    throw new PayoutRejectedError(`Fystack withdrawal ${w.status}: ${w.error_reason ?? 'no reason given'}`);
  }

  const hash = fystackTxHash(w);
  if (!hash) return null;
  return {
    ...p,
    status: 'SUCCESS',
    txHash: hash,
    explorerUrl: explorerTx(hash),
    note: receipt === snipe.refund ? 'Deposit returned' : bankNote(snipe),
  };
}

export async function payoutInfo() {
  const provider = activeProvider();
  // Gaian is paid from the settlement account, so it only counts if we hold that key
  const local = gaianConfigured && (await settlementKey().catch(() => null)) ? 'gaian-sandbox' : null;
  const info: Record<string, unknown> = { provider, mode: config.payout.provider, fystackConfigured, local };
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
