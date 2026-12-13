import { Address, Keypair, nativeToScVal, Operation, rpc as Rpc, TransactionBuilder } from '@stellar/stellar-sdk';
import { AssembledTransaction } from '@stellar/stellar-sdk/contract';
import { currentPasskey, openKit, PASSPHRASE, RPC_URL } from './passkey';
import { fundWithFriendbot } from './stellar';
import type { EscrowRef, Snipe } from './types';

// Taking a deposit out of the escrow contract without our server. Everything here talks to the
// Stellar network directly, so it works while we're down.

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function withdraw(owner: string, e: EscrowRef, signXdr: (xdr: string) => Promise<string>): Promise<string> {
  try {
    return await send(owner, e, signXdr);
  } catch (err) {
    // the contract's own answers: it doesn't know the deposit, or nothing is left of it
    if (err instanceof Error && /Error\(Contract, #[34]\)/.test(err.message)) throw new Error('This money already left the smart contract.');
    throw err;
  }
}

async function send(owner: string, e: EscrowRef, signXdr: (xdr: string) => Promise<string>): Promise<string> {
  const rpc = new Rpc.Server(RPC_URL);
  const args = [new Address(owner).toScVal(), nativeToScVal(Uint8Array.from(e.id.match(/../g)!, (h) => parseInt(h, 16)), { type: 'bytes' })];
  const build = async (source: string, op: ReturnType<typeof Operation.invokeContractFunction>) =>
    rpc.prepareTransaction(new TransactionBuilder(await rpc.getAccount(source), { fee: '1000', networkPassphrase: PASSPHRASE }).addOperation(op).setTimeout(120).build());

  let signed;
  if (owner.startsWith('C')) {
    const wallet = currentPasskey();
    if (wallet?.address !== owner) throw new Error('Sign in with your passkey again');
    const { kit, PasskeyClient } = await openKit();
    kit.wallet = new PasskeyClient({ contractId: owner, rpcUrl: RPC_URL, networkPassphrase: PASSPHRASE });
    kit.keyId = wallet.keyId;
    // a passkey wallet can't pay fees, so a new test account made for this one transaction does
    const payer = Keypair.random();
    await fundWithFriendbot(payer.publicKey());
    const call = await AssembledTransaction.build({ contractId: e.contract, method: 'withdraw', args, publicKey: payer.publicKey(), rpcUrl: RPC_URL, networkPassphrase: PASSPHRASE, parseResultXdr: () => null });
    await kit.sign(call);
    const op = call.built?.operations[0];
    if (op?.type !== 'invokeHostFunction') throw new Error('The withdrawal could not be prepared');
    // simulated again with the signature in place, so the fee covers checking it
    const tx = await build(payer.publicKey(), Operation.invokeHostFunction({ func: op.func, auth: op.auth }));
    tx.sign(payer);
    signed = tx;
  } else {
    const tx = await build(owner, Operation.invokeContractFunction({ contract: e.contract, function: 'withdraw', args }));
    signed = TransactionBuilder.fromXDR(await signXdr(tx.toXDR()), PASSPHRASE);
  }

  const { hash, status } = await rpc.sendTransaction(signed);
  if (status === 'ERROR') throw new Error("The network didn't take the transaction");
  for (let i = 0; i < 40; i++) {
    await wait(1500);
    const got = await rpc.getTransaction(hash).catch(() => null);
    if (got?.status === 'SUCCESS') return hash;
    if (got?.status === 'FAILED') throw new Error('The withdrawal failed. The money may already be out.');
  }
  throw new Error('The network is slow to confirm, check again in a minute');
}

// the deposit is in the contract and we haven't started moving it
export const inEscrow = (s: Snipe) =>
  Boolean(s.deposit?.escrow && s.deposit.txHash && !s.deposit.escrow.sent && !s.refund && !s.planId) && (s.status === 'WATCHING' || s.status === 'CANCELLED' || s.status === 'FAILED');

// Kept on this device, so the money can be found when our server can't be reached.
export interface SavedEscrow extends EscrowRef {
  snipeId: string;
  amount: string;
}
const key = (owner: string) => `rs:escrow:${owner}`;

export function saveEscrows(owner: string, snipes: Snipe[]) {
  // taking back a plan returns its unused months and the one that's running
  const left = (s: Snipe) =>
    s.kind !== 'plan' || !s.plan?.shares
      ? Number(s.deposit!.amount)
      : s.plan.shares.slice(s.plan.cycle).reduce((sum, x) => sum + Number(x), 0) + snipes.filter((m) => m.planId === s.id && m.status === 'WATCHING').reduce((sum, m) => sum + Number(m.deposit!.amount), 0);
  const rows: SavedEscrow[] = snipes.filter(inEscrow).map((s) => ({ ...s.deposit!.escrow!, snipeId: s.id, amount: String(left(s)) }));
  try {
    if (rows.length) localStorage.setItem(key(owner), JSON.stringify(rows));
    else localStorage.removeItem(key(owner));
  } catch {
    // private browsing: the snipe list still has the button
  }
}

export function savedEscrows(owner: string): SavedEscrow[] {
  try {
    const rows = JSON.parse(localStorage.getItem(key(owner)) ?? '[]');
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}
