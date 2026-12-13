import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  Asset,
  BASE_FEE,
  Horizon,
  Keypair,
  Memo,
  Networks,
  Operation,
  type Transaction,
  TransactionBuilder,
} from '@stellar/stellar-sdk';
import { config } from '../config.js';

// Server-held testnet hot wallet. It's the payout rail when no Fystack keys are
// configured, and it's where bank/QR payouts settle before the local leg.

const { payout } = config;
const horizon = new Horizon.Server(payout.horizonUrl);
const USDC = new Asset('USDC', payout.usdcIssuer);

// leave room for base reserve + trustline subentries + fees
const XLM_BUFFER = 3;

interface TreasuryFile {
  secret: string;
  settlementSecret: string;
}

let state: { treasury: Keypair; settlement: string; settlementKey: Keypair } | null = null;
let ready: Promise<void> | null = null;

// Stellar sequence numbers make concurrent submits from one account collide.
let queue: Promise<unknown> = Promise.resolve();
function serialize<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

async function friendbot(address: string) {
  const res = await fetch(`https://friendbot.stellar.org?addr=${address}`);
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { detail?: string } | null;
    if (res.status === 400 && /already|exist/i.test(body?.detail ?? '')) return;
    throw new Error(`Friendbot failed (${res.status}): ${body?.detail ?? 'unknown error'}`);
  }
}

async function accountExists(address: string) {
  try {
    await horizon.loadAccount(address);
    return true;
  } catch (err) {
    if (isNotFound(err)) return false;
    throw err;
  }
}

function isNotFound(err: unknown) {
  return (err as { response?: { status?: number } })?.response?.status === 404;
}

async function readFile(): Promise<Partial<TreasuryFile>> {
  try {
    return JSON.parse(await fs.readFile(payout.walletFile, 'utf8'));
  } catch {
    return {};
  }
}

async function writeFile(data: TreasuryFile) {
  await fs.mkdir(path.dirname(payout.walletFile), { recursive: true });
  await fs.writeFile(payout.walletFile, JSON.stringify(data, null, 2));
}

async function init() {
  const saved = await readFile();
  const treasury = Keypair.fromSecret(payout.treasurySecret || saved.secret || Keypair.random().secret());
  // with only the treasury pinned (no disk), derive it, or each restart would settle to a new account
  const settlementKp = saved.settlementSecret
    ? Keypair.fromSecret(saved.settlementSecret)
    : payout.treasurySecret
      ? Keypair.fromRawEd25519Seed(createHash('sha256').update(`settlement:${payout.treasurySecret}`).digest())
      : Keypair.random();

  if (!payout.treasurySecret) {
    await writeFile({ secret: treasury.secret(), settlementSecret: settlementKp.secret() });
  }

  if (!(await accountExists(treasury.publicKey()))) {
    console.log(`[treasury] funding ${treasury.publicKey()} with Friendbot`);
    await friendbot(treasury.publicKey());
  }

  const settlement = payout.settlementAddress || settlementKp.publicKey();
  if (!payout.settlementAddress && !(await accountExists(settlement))) {
    await friendbot(settlement);
  }

  state = { treasury, settlement, settlementKey: settlementKp };
  console.log(`[treasury] ready ${treasury.publicKey()} (settlement ${settlement})`);
}

export function ensureTreasury(): Promise<void> {
  if (!ready) {
    ready = init().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}

export async function treasuryAddress() {
  await ensureTreasury();
  return state!.treasury.publicKey();
}

export async function treasuryInfo() {
  await ensureTreasury();
  return { address: state!.treasury.publicKey(), settlement: state!.settlement };
}

export async function settlementAddress() {
  await ensureTreasury();
  return state!.settlement;
}

// Null when SETTLEMENT_ADDRESS points at an account we hold no key for.
export async function settlementKey(): Promise<Keypair | null> {
  await ensureTreasury();
  return state!.settlementKey.publicKey() === state!.settlement ? state!.settlementKey : null;
}

// Friendbot only funds new accounts, so once the treasury runs low we roll to a
// fresh one and merge the old balance into it.
async function rotate() {
  const old = state!.treasury;
  const next = Keypair.random();
  await friendbot(next.publicKey());

  const account = await horizon.loadAccount(old.publicKey());
  const hasTrustlines = account.balances.some((b) => b.asset_type !== 'native');
  if (!hasTrustlines) {
    const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.accountMerge({ destination: next.publicKey() }))
      .setTimeout(30)
      .build();
    tx.sign(old);
    await horizon.submitTransaction(tx).catch((err) => console.warn('[treasury] merge failed:', describe(err)));
  }

  state = { ...state!, treasury: next };
  if (!payout.treasurySecret) {
    const saved = await readFile();
    await writeFile({ secret: next.secret(), settlementSecret: saved.settlementSecret ?? Keypair.random().secret() });
  }
  console.log(`[treasury] rotated to ${next.publicKey()}`);
}

function balanceOf(account: Horizon.AccountResponse, asset: Asset): number | null {
  const line = account.balances.find((b) =>
    asset.isNative()
      ? b.asset_type === 'native'
      : 'asset_code' in b && b.asset_code === asset.getCode() && b.asset_issuer === asset.getIssuer(),
  );
  return line ? Number(line.balance) : null;
}

export function describe(err: unknown): string {
  const codes = (err as { response?: { data?: { extras?: { result_codes?: unknown } } } })?.response?.data?.extras
    ?.result_codes;
  if (codes) return `Horizon rejected the tx: ${JSON.stringify(codes)}`;
  return err instanceof Error ? err.message : String(err);
}

export async function txSucceeded(hash: string): Promise<boolean | null> {
  try {
    const tx = await horizon.transactions().transaction(hash).call();
    return tx.successful;
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

// Whether a payment can no longer land: it failed, or the network is past its deadline and never
// saw it. The ledger's own clock is read first, so a Horizon that lags behind can't mislead us.
export async function neverLanded(hash: string, expiresAt: string): Promise<boolean> {
  const { records } = await horizon.ledgers().order('desc').limit(1).call();
  const landed = await txSucceeded(hash);
  return landed === false || (landed === null && Date.parse(records[0].closed_at) > Date.parse(expiresAt));
}

// Sends a signed payment. An error isn't proof it failed, so callers look the hash up afterwards.
export const submitTx = (tx: Transaction) => horizon.submitTransaction(tx);

export interface TreasuryPayment {
  destination: string;
  usdcAmount: number;
  xlmUsd: number;
  // send exactly this much XLM instead of converting usdcAmount (a held deposit, a refund)
  fixedXlm?: string;
  memo: string;
  onSigned?: (hash: string) => Promise<void>;
}

export interface TreasuryResult {
  hash: string;
  asset: 'USDC' | 'XLM';
  amount: string;
  createdAccount: boolean;
}

// nothing was signed and trying again won't help, so it reads like a 400
const refused = (message: string) => Object.assign(new Error(message), { status: 400 });

export function sendPayment(p: TreasuryPayment): Promise<TreasuryResult> {
  return serialize(async () => {
    await ensureTreasury();
    if (p.destination === state!.treasury.publicKey()) throw refused("Recipient can't be the treasury itself");

    let source = await horizon.loadAccount(state!.treasury.publicKey());
    let dest: Horizon.AccountResponse | null = null;
    try {
      dest = await horizon.loadAccount(p.destination);
    } catch (err) {
      if (!isNotFound(err)) throw err;
    }

    // Pay real USDC when both sides can hold it. A fresh testnet treasury has no
    // USDC, so the usual path is the XLM equivalent at the Reflector XLM/USD rate.
    const treasuryUsdc = balanceOf(source, USDC) ?? 0;
    const destTrustsUsdc = dest ? balanceOf(dest, USDC) !== null : false;
    const useUsdc = !p.fixedXlm && treasuryUsdc >= p.usdcAmount && destTrustsUsdc;

    const amount = p.fixedXlm ?? (useUsdc ? p.usdcAmount.toFixed(7) : (p.usdcAmount / p.xlmUsd).toFixed(7));

    if (!useUsdc) {
      const needed = Number(amount) + XLM_BUFFER;
      if ((balanceOf(source, Asset.native()) ?? 0) < needed) {
        await rotate();
        source = await horizon.loadAccount(state!.treasury.publicKey());
        const available = (balanceOf(source, Asset.native()) ?? 0) - XLM_BUFFER;
        if (available < Number(amount)) {
          const maxUsdc = Math.floor(available * p.xlmUsd);
          throw new Error(`Testnet treasury can cover about ${maxUsdc} USDC per payout right now`);
        }
      }
    }

    let op;
    let createdAccount = false;
    if (!dest) {
      if (useUsdc) throw new Error("Recipient account doesn't exist yet");
      if (Number(amount) < 1) throw refused('A new Stellar account needs at least 1 XLM; raise the amount');
      op = Operation.createAccount({ destination: p.destination, startingBalance: amount });
      createdAccount = true;
    } else {
      op = Operation.payment({ destination: p.destination, asset: useUsdc ? USDC : Asset.native(), amount });
    }

    const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
      .addOperation(op)
      .addMemo(Memo.text(p.memo.slice(0, 28)))
      .setTimeout(30)
      .build();
    tx.sign(state!.treasury);
    const hash = Buffer.from(tx.hash()).toString('hex');

    // persist the hash before submitting so a crash here can be reconciled
    await p.onSigned?.(hash);

    try {
      await horizon.submitTransaction(tx);
    } catch (err) {
      // a timeout doesn't mean it failed; ask Horizon before giving up
      if ((await txSucceeded(hash).catch(() => null)) !== true) {
        // keep Horizon's status: a 400 is a clear no, anything else leaves it open
        throw Object.assign(new Error(describe(err)), { status: (err as { response?: { status?: number } })?.response?.status });
      }
    }

    return { hash, asset: useUsdc ? 'USDC' : 'XLM', amount, createdAccount };
  });
}

// Stable secrets for other services (sign-in keys), derived so they survive restarts.
export async function derivedSeed(label: string): Promise<Buffer> {
  await ensureTreasury();
  return createHash('sha256').update(`${label}:${state!.treasury.secret()}`).digest();
}

// Login secrets, kept apart from the treasury's own when SESSION_SECRET is set.
export async function authSeed(label: string): Promise<Buffer> {
  return config.sessionSecret ? createHash('sha256').update(`${label}:${config.sessionSecret}`).digest() : derivedSeed(label);
}
