import { createHash } from 'node:crypto';
import { Address, nativeToScVal, Networks, Operation, scValToNative, StrKey, TransactionBuilder, type xdr } from '@stellar/stellar-sdk';
import { config } from '../config.js';
import { claimEscrowMove, getSnipe, listSnipes, markReleased, markTakenBack } from '../store.js';
import type { EscrowRef, Snipe } from '../types.js';
import { FORWARD_TTL_MS, relayAddress, rpc, submit, toStroops, XLM_CONTRACT } from './passkey.js';
import { describe, txSucceeded } from './treasury.js';

// The contract in contracts/escrow. It holds a deposit until the rate arrives, and can only pay
// our Fystack wallet or the sender. Off unless ESCROW_CONTRACT_ID is set.

// the sender took their money out of the contract without us
export class TakenBackError extends Error {}

const bytes = (hex: string) => nativeToScVal(Buffer.from(hex, 'hex'), { type: 'bytes' });
const i128 = (stroops: bigint) => nativeToScVal(stroops, { type: 'i128' });

// Simulates a read. Nothing is sent, so it costs nothing.
async function view(contract: string, name: string, args: xdr.ScVal[] = []) {
  const tx = new TransactionBuilder(await rpc.getAccount(await relayAddress()), { fee: '100', networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.invokeContractFunction({ contract, function: name, args }))
    .setTimeout(30)
    .build();
  const sim = await rpc.simulateTransaction(tx);
  if (!('result' in sim) || !sim.result) throw new Error(`Couldn't read the escrow contract: ${'error' in sim ? sim.error.split('\n')[0] : 'no result'}`);
  return scValToNative(sim.result.retval);
}

let checked: Promise<string | null> | null = null;

// The contract's address if it's switched on and set up for this server, or null. A contract
// that answers to another key or pays another wallet is never used.
export function escrowContract(vault: string): Promise<string | null> {
  const id = config.escrowContract;
  if (!id) return Promise.resolve(null);
  checked ??= (async () => {
    if (!StrKey.isValidContract(id)) throw new Error('ESCROW_CONTRACT_ID is not a contract address');
    const got = (await view(id, 'config')) as { operator: string; payout: string; token: string };
    const want = { operator: await relayAddress(), payout: vault, token: XLM_CONTRACT };
    const wrong = (Object.keys(want) as (keyof typeof want)[]).filter((k) => got[k] !== want[k]);
    if (wrong.length) {
      console.error(`[escrow] off: ${wrong.map((k) => `its ${k} is ${got[k]}, not ${want[k]}`).join('; ')}`);
      return null;
    }
    console.log(`[escrow] on, deposits go to ${id}`);
    return id;
  })().catch((err) => {
    checked = null;
    console.warn('[escrow] not ready, deposits go to the vault:', describe(err));
    return null;
  });
  return checked;
}

export const newEscrow = (contract: string, snipeId: string): EscrowRef => ({
  contract,
  id: createHash('sha256').update(`ratesniper:${snipeId}`).digest('hex'),
  part: 0,
});

export const depositOp = (owner: string, e: EscrowRef, xlm: string, auth?: xdr.SorobanAuthorizationEntry[]) =>
  Operation.invokeContractFunction({ contract: e.contract, function: 'deposit', args: [new Address(owner).toScVal(), bytes(e.id), i128(toStroops(xlm))], auth });

const held = (owner: string, e: EscrowRef): Promise<{ left: bigint; parts: number } | null> =>
  view(e.contract, 'get', [new Address(owner).toScVal(), bytes(e.id)]) as Promise<{ left: bigint; parts: number } | null>;

// Moves this snipe's part out of the contract once: to Fystack, or home. If an earlier try got
// through it returns that one, which can be the other kind, so callers look at `kind`.
export async function moveOut(id: string, kind: 'release' | 'refund', xlm: string): Promise<{ kind: 'release' | 'refund'; hash: string }> {
  const s = await getSnipe(id);
  const e = s?.deposit?.escrow;
  if (!s || !e) throw new Error('This deposit is not in the escrow contract');
  const last = e.sent;
  if (last) {
    const landed = await txSucceeded(last.hash);
    if (landed) return finish(id, last);
    // it can still land until it expires
    if (landed === null && Date.now() - Date.parse(last.at) < FORWARD_TTL_MS) throw new Error('The escrow contract is still confirming');
  }
  const now = await held(s.owner, e);
  if (!now) throw new Error("The escrow contract doesn't know this deposit yet");
  if (now.parts > e.part) throw new Error('This part already left the escrow contract');
  if (now.left < toStroops(xlm)) throw new TakenBackError('You took this deposit back yourself');
  if (now.parts < e.part) throw new Error('An earlier month has to finish first');

  const op = Operation.invokeContractFunction({
    contract: e.contract,
    function: kind,
    args: [new Address(s.owner).toScVal(), bytes(e.id), nativeToScVal(e.part, { type: 'u32' }), i128(toStroops(xlm))],
  });
  const { hash } = await submit(op, async (hash) => {
    if (!(await claimEscrowMove(id, last?.hash, { kind, hash, at: new Date().toISOString() }))) throw new Error('Another server is already moving this deposit');
  });
  return finish(id, { kind, hash });
}

async function finish(id: string, { kind, hash }: { kind: 'release' | 'refund'; hash: string }) {
  if (kind === 'release') await markReleased(id, hash);
  console.log(`[escrow] ${id} ${kind} ${hash}`);
  return { kind, hash };
}

// Looks for money the sender took out of the contract themselves.
export async function syncTakenBack(snipes: Snipe[]): Promise<void> {
  for (const s of snipes) {
    const e = s.deposit?.escrow;
    if (!e || !holdsEscrow(s)) continue;
    const now = await held(s.owner, e);
    if (now && (await markTakenBack(s.id, now.left))) console.log(`[escrow] ${s.id} was taken back by its sender`);
  }
}

// the deposit landed in the contract and none of our own moves has been sent yet
export const holdsEscrow = (s: Snipe) =>
  Boolean(s.deposit?.escrow && s.deposit.txHash && !s.deposit.escrow.sent && !s.refund) && ['WATCHING', 'CANCELLED', 'FAILED'].includes(s.status);

// XLM that Fystack still has to pay out: deposits it holds itself, and the ones in the contract,
// which it pays from its own balance before it counts what the contract sent
export async function stillOwed(): Promise<number> {
  const owes = (s: Snipe) => {
    const d = s.deposit;
    if (!d || d.rail !== 'fystack') return false;
    // a new escrow snipe is counted before its deposit arrives, so two at once can't both get the last of it
    if (s.status === 'AWAITING_DEPOSIT') return Boolean(d.escrow);
    if (!d.txHash) return false;
    if (s.status === 'WATCHING' || s.status === 'EXECUTING') return true;
    // refunds it hasn't sent yet. The contract pays its own
    return Boolean(s.refundKey) && !s.refund && (!d.escrow || Boolean(d.escrow.released)) && (s.kind !== 'plan' || Boolean(s.refundXlm));
  };
  return (await listSnipes()).filter(owes).reduce((sum, s) => sum + Number(inContract(s)), 0);
}

// This snipe's own share of its deposit. A plan's is the months it hasn't started.
export function inContract(s: Snipe): string {
  if (s.kind !== 'plan' || !s.plan?.shares) return s.deposit!.amount;
  const left = s.plan.shares.slice(s.plan.cycle).reduce((sum, x) => sum + toStroops(x), 0n);
  return `${left / 10_000_000n}.${(left % 10_000_000n).toString().padStart(7, '0')}`;
}
