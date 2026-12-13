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
import { callOf, depositCall, FORWARD_TTL_MS, isPasskeyWallet, passkeyBalance, PasskeyError, rpc, submitPasskeyEscrow, submitPasskeyTransfer } from './passkey.js';
import { depositOp, escrowContract, escrowOwed, newEscrow } from './escrow.js';
import { activeProvider, fystackSpendable, fystackVaultAddress } from './payout.js';
import { getRate } from './reflector.js';
import { describe, treasuryAddress, txSucceeded } from './treasury.js';

const horizon = new Horizon.Server(config.payout.horizonUrl);
const explorerTx = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;

// fee + the 1 XLM base reserve the sender must keep
const SENDER_BUFFER_XLM = 1.5;

// how long a signed payment can still land, plus some slack
const PAYMENT_TTL_SEC = 180;
// what a contract call may cost the sender, in stroops. A deposit is about 0.05 XLM
const MAX_CALL_FEE = 5_000_000;
const PAYMENT_DEAD_MS = (PAYMENT_TTL_SEC + 30) * 1000;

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
  const amount = (usdc / xlm.value).toFixed(7);
  const vault = await vaultAddress();
  const contract = await holder(vault, Number(amount));
  return {
    asset: 'XLM',
    amount,
    xlmUsd: xlm.value,
    destination: contract ?? vault,
    ...(contract && { escrow: newEscrow(contract, id) }),
    rail: activeProvider(),
    // long enough that no two snipes share one, so a payment can only ever count once
    memo: `RS ${id.replaceAll('-', '').slice(0, 24)}`,
  };
}

// The escrow contract if this deposit should go there. Fystack doesn't count money a contract sends
// it, so it pays from what it already knows about: past that, deposits go to its wallet directly.
async function holder(vault: string, xlm: number): Promise<string | null> {
  if (!config.escrowContract || activeProvider() !== 'fystack' || config.fystack.asset.toUpperCase() !== 'XLM') return null;
  const contract = await escrowContract(vault);
  if (!contract) return null;
  try {
    const [has, owed] = await Promise.all([fystackSpendable(), escrowOwed()]);
    if (has >= owed + xlm) return contract;
    console.warn(`[escrow] Fystack counts ${has} XLM and owes ${owed}, so this deposit goes to the vault. Send it some test XLM.`);
  } catch (err) {
    console.warn('[escrow] no balance from Fystack, so this deposit goes to the vault:', describe(err));
  }
  return null;
}

const notEnough = (d: Deposit, xlm: number) =>
  new DepositError(`Not enough XLM: this snipe needs ${Number(d.amount).toFixed(2)} XLM and your wallet has ${xlm.toFixed(2)}`);

// What the owner's wallet has to sign: a payment to the vault for a Cavos wallet,
// a token transfer for a passkey wallet.
export async function buildDeposit(snipe: Snipe): Promise<{ xdr: string } | { call: ReturnType<typeof depositCall> & { escrowId?: string } }> {
  const d = snipe.deposit;
  if (!d) throw new DepositError('This snipe has no deposit to make');
  if (await earlierDeposit(snipe)) throw new DepositError('Your deposit already arrived. It shows up here in a minute.');

  if (isPasskeyWallet(snipe.owner)) {
    const xlm = await passkeyBalance(snipe.owner);
    if (xlm < Number(d.amount)) throw notEnough(d, xlm);
    const call = depositCall(snipe.owner, d.destination, d.amount);
    return { call: d.escrow ? { ...call, contract: d.escrow.contract, escrowId: d.escrow.id } : call };
  }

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
    throw notEnough(d, xlm);
  }

  if (d.escrow) {
    const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET }).addOperation(depositOp(snipe.owner, d.escrow, d.amount)).setTimeout(PAYMENT_TTL_SEC).build();
    const ready = await rpc.prepareTransaction(tx).catch((err) => {
      console.warn(`[escrow] ${snipe.id} deposit can't be prepared: ${describe(err)}`);
      throw new DepositError("The deposit couldn't be prepared, try again in a minute");
    });
    return { xdr: ready.toXDR() };
  }

  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.payment({ destination: d.destination, asset: Asset.native(), amount: d.amount }))
    .addMemo(Memo.text(d.memo))
    .setTimeout(PAYMENT_TTL_SEC)
    .build();
  return { xdr: tx.toXDR() };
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
  const expires = Number(tx.timeBounds?.maxTime ?? 0);
  const asked = d.escrow
    ? op.type === 'invokeHostFunction' && op.func.toXDR('base64') === callOf(depositOp(snipe.owner, d.escrow, d.amount)) && Number(tx.fee) <= MAX_CALL_FEE
    : op.type === 'payment' && op.destination === d.destination && op.asset.isNative() && Number(op.amount) === Number(d.amount) && tx.memo.type === 'text' && memoText(tx) === d.memo;
  const ok =
    tx.source === snipe.owner &&
    tx.operations.length === 1 &&
    asked &&
    (!op.source || op.source === snipe.owner) &&
    // one that never expires could land long after we stopped looking for it
    expires > 0 &&
    expires <= Date.now() / 1000 + PAYMENT_TTL_SEC + 60 &&
    tx.signatures.length > 0;
  if (!ok) throw new DepositError("The signed transaction doesn't match this snipe's deposit");
  return tx;
}

// An earlier try for this snipe: its hash if it landed, null if it's dead. While it could still
// land nobody gets to send a second one.
async function earlierDeposit(snipe: Snipe): Promise<string | null> {
  const { pendingHash, pendingAt } = snipe.deposit!;
  if (!pendingHash) return null;
  const landed = await txSucceeded(pendingHash);
  if (landed) return pendingHash;
  const ttl = isPasskeyWallet(snipe.owner) ? FORWARD_TTL_MS : PAYMENT_DEAD_MS;
  if (landed === null && Date.now() - Date.parse(pendingAt ?? '1970-01-01') < ttl) {
    throw new DepositError('Your last deposit is still confirming. Give it a few minutes.');
  }
  return null;
}

// Returns the confirmed deposit. `onSubmitting` saves the hash first, so if we
// crash or Horizon times out the worker can still find the payment later.
export async function submitDeposit(
  snipe: Snipe,
  signedXdr: string,
  onSubmitting: (hash: string) => Promise<void>,
  onRejected: (hash: string) => Promise<void>,
): Promise<Deposit> {
  if (isPasskeyWallet(snipe.owner)) return submitPasskeyDeposit(snipe, signedXdr, onSubmitting);
  const tx = checkSigned(snipe, signedXdr);
  const hash = Buffer.from(tx.hash()).toString('hex');
  // sending the very same payment again is harmless, a different one is not
  if (snipe.deposit!.pendingHash !== hash) {
    const landed = await earlierDeposit(snipe);
    if (landed) return confirmed(snipe.deposit!, landed);
  }
  await onSubmitting(hash);

  try {
    await horizon.submitTransaction(tx);
  } catch (err) {
    if ((await txSucceeded(hash).catch(() => null)) !== true) {
      const { status, data } = (err as { response?: { status?: number; data?: { extras?: { result_codes?: { transaction?: string } } } } }).response ?? {};
      // a used sequence number can mean this very payment just went through
      if (status === 400 && data?.extras?.result_codes?.transaction !== 'tx_bad_seq') await onRejected(hash);
      throw new DepositError(`Deposit was rejected: ${describe(err)}`);
    }
  }
  return confirmed(snipe.deposit!, hash);
}

async function submitPasskeyDeposit(snipe: Snipe, signedXdr: string, onSubmitting: (hash: string) => Promise<void>) {
  const d = snipe.deposit!;
  const landed = await earlierDeposit(snipe);
  if (landed) return confirmed(d, landed);
  try {
    const { escrow } = d;
    const hash = escrow
      ? await submitPasskeyEscrow(signedXdr, (auth) => depositOp(snipe.owner, escrow, d.amount, auth), { from: snipe.owner, contract: escrow.contract, xlm: d.amount }, onSubmitting)
      : await submitPasskeyTransfer(signedXdr, snipe.owner, d.destination, d.amount, onSubmitting);
    return confirmed(d, hash);
  } catch (err) {
    throw err instanceof PasskeyError ? new DepositError(err.message) : err;
  }
}

export function confirmed(d: Deposit, hash: string): Deposit {
  return {
    ...d,
    pendingHash: undefined,
    pendingAt: undefined,
    txHash: hash,
    explorerUrl: explorerTx(hash),
    confirmedAt: new Date().toISOString(),
  };
}
