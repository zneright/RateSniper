import {
  Asset,
  BASE_FEE,
  Horizon,
  Memo,
  Networks,
  Operation,
  Transaction,
  TransactionBuilder,
} from '@stellar/stellar-sdk';
import { config } from '../config.js';
import type { Deposit, Snipe } from '../types.js';
import { activeProvider, fystackVaultAddress } from './payout.js';
import { getRate } from './reflector.js';
import { describe, treasuryAddress, txSucceeded } from './treasury.js';

const horizon = new Horizon.Server(config.payout.horizonUrl);
const explorerTx = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;

// fee + the 1 XLM base reserve the sender must keep
const SENDER_BUFFER_XLM = 1.5;

export class DepositError extends Error {}

export async function vaultAddress() {
  if (config.payout.vaultAddress) return config.payout.vaultAddress;
  return activeProvider() === 'fystack' ? fystackVaultAddress() : treasuryAddress();
}

// What the user has to send for this snipe. Sized at today's Reflector XLM price,
// and paid back out as exactly this much XLM, so the vault never runs a balance.
export async function planDeposit(id: string, usdc: number): Promise<Deposit> {
  const xlm = await getRate('XLM/USD');
  if (xlm.source === 'fallback') throw new DepositError('XLM price is unavailable right now, try again in a minute');
  return {
    asset: 'XLM',
    amount: (usdc / xlm.value).toFixed(7),
    xlmUsd: xlm.value,
    destination: await vaultAddress(),
    rail: activeProvider(),
    memo: `RS ${id.slice(0, 8)}`,
  };
}

// An unsigned payment from the owner's wallet to the vault. The client has Cavos sign it.
export async function buildDepositXdr(snipe: Snipe): Promise<string> {
  const d = snipe.deposit;
  if (!d) throw new DepositError('This snipe has no deposit to make');

  let account: Horizon.AccountResponse;
  try {
    account = await horizon.loadAccount(snipe.owner);
  } catch (err) {
    if ((err as { response?: { status?: number } })?.response?.status === 404) {
      throw new DepositError('Your wallet is not on testnet yet. Fund it with Friendbot first.');
    }
    throw err;
  }
  const xlm = Number(account.balances.find((b) => b.asset_type === 'native')?.balance ?? 0);
  if (xlm < Number(d.amount) + SENDER_BUFFER_XLM) {
    throw new DepositError(
      `Not enough XLM: this snipe needs ${Number(d.amount).toFixed(2)} XLM and your wallet has ${xlm.toFixed(2)}`,
    );
  }

  return new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.payment({ destination: d.destination, asset: Asset.native(), amount: d.amount }))
    .addMemo(Memo.text(d.memo))
    .setTimeout(180)
    .build()
    .toXDR();
}

const memoText = (tx: Transaction) => {
  const v = tx.memo.value;
  return v == null ? '' : typeof v === 'string' ? v : Buffer.from(v).toString('utf8');
};

// Never submit what the user signed without checking it's exactly the deposit we asked for.
function checkSigned(snipe: Snipe, signedXdr: string): Transaction {
  const d = snipe.deposit!;
  let tx: Transaction;
  try {
    const parsed = TransactionBuilder.fromXDR(signedXdr, Networks.TESTNET);
    if (!(parsed instanceof Transaction)) throw new Error('fee bump');
    tx = parsed;
  } catch {
    throw new DepositError("That isn't a valid signed deposit");
  }

  const op = tx.operations[0];
  const ok =
    tx.source === snipe.owner &&
    tx.operations.length === 1 &&
    op.type === 'payment' &&
    op.destination === d.destination &&
    op.asset.isNative() &&
    Number(op.amount) === Number(d.amount) &&
    tx.memo.type === 'text' &&
    memoText(tx) === d.memo &&
    tx.signatures.length > 0;
  if (!ok) throw new DepositError("The signed transaction doesn't match this snipe's deposit");
  return tx;
}

// Returns the confirmed deposit. `onSubmitting` saves the hash first, so if we
// crash or Horizon times out the worker can still find the payment later.
export async function submitDeposit(
  snipe: Snipe,
  signedXdr: string,
  onSubmitting: (hash: string) => Promise<void>,
): Promise<Deposit> {
  const tx = checkSigned(snipe, signedXdr);
  const hash = Buffer.from(tx.hash()).toString('hex');
  await onSubmitting(hash);

  try {
    await horizon.submitTransaction(tx);
  } catch (err) {
    if ((await txSucceeded(hash).catch(() => null)) !== true) {
      throw new DepositError(`Deposit was rejected: ${describe(err)}`);
    }
  }
  return confirmed(snipe.deposit!, hash);
}

export function confirmed(d: Deposit, hash: string): Deposit {
  return {
    ...d,
    pendingHash: undefined,
    txHash: hash,
    explorerUrl: explorerTx(hash),
    confirmedAt: new Date().toISOString(),
  };
}
