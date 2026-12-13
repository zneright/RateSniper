import { createHash, createHmac, createPublicKey, randomBytes, timingSafeEqual, verify } from 'node:crypto';
import { Address, Asset, Horizon, Keypair, nativeToScVal, Networks, Operation, rpc as Rpc, scValToNative, StrKey, TransactionBuilder, type xdr } from '@stellar/stellar-sdk';
import { config } from '../config.js';
import { readDoc, updateDoc } from '../db.js';
import { AuthError, issueSession, spend } from './auth.js';
import { authSeed, derivedSeed, describe, settlementKey, txSucceeded } from './treasury.js';

// Passkey wallets are Soroban smart contracts (C… addresses) made with Passkey Kit.
// They can't pay network fees, so this server submits their transactions from its own
// relay account. It only ever submits two things: a new wallet, and a deposit that
// matches a snipe exactly.

// the audited wallet build Passkey Kit 0.20 ships for testnet
const WALLET_WASM = '97ce047884106b1c6c3bb40b8973cc48db1c4dad95c9e20462bf2c701daa764e';
export const XLM_CONTRACT = Asset.native().contractId(Networks.TESTNET);
const TX_TTL_SEC = 60;
const CHALLENGE_TTL_MS = 5 * 60_000;

export const rpc = new Rpc.Server(config.reflector.rpcUrl);
const horizon = new Horizon.Server(config.payout.horizonUrl);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sha256 = (data: Uint8Array | string) => createHash('sha256').update(data).digest();

export class PasskeyError extends Error {}
// thrown by a beforeSend hook to stop a transaction
export class NotSent extends Error {}

export const isPasskeyWallet = (address: string) => StrKey.isValidContract(address);
export const isWallet = (address: string) => StrKey.isValidEd25519PublicKey(address) || isPasskeyWallet(address);

// ---- relay account ----

let relay: Promise<Keypair> | null = null;

function relayKey(): Promise<Keypair> {
  relay ??= (async () => {
    const key = Keypair.fromRawEd25519Seed(await derivedSeed('passkey-relay'));
    try {
      await horizon.loadAccount(key.publicKey());
    } catch (err) {
      if ((err as { response?: { status?: number } })?.response?.status !== 404) throw err;
      const res = await fetch(`https://friendbot.stellar.org?addr=${key.publicKey()}`);
      if (!res.ok) throw new Error(`Friendbot couldn't fund the relay account (${res.status})`);
    }
    return key;
  })().catch((err) => {
    relay = null;
    throw err;
  });
  return relay;
}

export const relayAddress = async () => (await relayKey()).publicKey();

// one at a time: every transaction uses the relay's next sequence number
let queue: Promise<unknown> = Promise.resolve();

interface Submitted {
  hash: string;
  value?: xdr.ScVal;
}

// `beforeSend` gets the hash first, so a crash after sending can still be followed up
export function submit(op: xdr.Operation, beforeSend?: (hash: string) => Promise<void>, from: () => Promise<Keypair> = relayKey): Promise<Submitted> {
  const run = queue.then(async () => {
    const key = await from();
    const tx = new TransactionBuilder(await rpc.getAccount(key.publicKey()), { fee: '10000', networkPassphrase: Networks.TESTNET })
      .addOperation(op)
      .setTimeout(TX_TTL_SEC)
      .build();
    // simulates with the signatures in place, so a bad one fails here and costs nothing
    const ready = await rpc.prepareTransaction(tx);
    ready.sign(key);
    const hash = Buffer.from(ready.hash()).toString('hex');
    await beforeSend?.(hash);

    const sent = await rpc.sendTransaction(ready);
    if (sent.status === 'ERROR' || sent.status === 'TRY_AGAIN_LATER') throw new Error(`The network didn't take the transaction (${sent.status})`);
    for (let i = 0; i < 30; i++) {
      await sleep(1000);
      const got = await rpc.getTransaction(hash).catch(() => null);
      if (got?.status === 'SUCCESS') return { hash, value: got.returnValue };
      if (got?.status === 'FAILED') throw new PasskeyError('The transaction failed on the network');
    }
    throw new Error('The network is slow to confirm, check again in a minute');
  });
  queue = run.catch(() => undefined);
  return run;
}

// ---- wallets ----

interface Wallet {
  address?: string; // missing until the creation is seen on-chain
  publicKey: string;
  txHash: string;
  createdAt: string;
}
type Wallets = Record<string, Wallet>; // by passkey id

// plain objects also answer to names like __proto__
const own = (w: Wallets, keyId: string): Wallet | undefined => (Object.hasOwn(w, keyId) ? w[keyId] : undefined);
const readWallets = async () => (await readDoc<Wallets>('passkeys', config.passkeysFile)) ?? {};
const editWallets = <R>(change: (w: Wallets) => R) => updateDoc<Wallets, R>('passkeys', config.passkeysFile, {}, change);

const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64url');
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');

// `inner` is the one call the signed one may make on the wallet's behalf
function onlyCall(signedXdr: string, inner?: xdr.Operation) {
  try {
    const tx = TransactionBuilder.fromXDR(signedXdr, Networks.TESTNET);
    if ('innerTransaction' in tx || tx.operations.length !== 1) throw new Error('shape');
    const op = tx.operations[0];
    if (op.type !== 'invokeHostFunction') throw new Error('type');
    const auth = op.auth ?? [];
    // a source-account entry would borrow the relay's own authority
    if (auth.length !== 1 || auth[0].credentials.type === 'sorobanCredentialsSourceAccount') throw new Error('auth');
    const nested = auth[0].rootInvocation.subInvocations;
    if (nested.length !== (inner ? 1 : 0)) throw new Error('nested');
    if (inner && (nested[0].subInvocations.length || argsOf(nested[0].function) !== argsOf(hostFunctionOf(inner)))) throw new Error('nested');
    return { func: op.func, auth };
  } catch {
    throw new PasskeyError("That isn't a valid passkey transaction");
  }
}

// Puts a new wallet on-chain. Making one proves you hold its passkey (the contract
// checks), and it can only happen once per address, so it also signs you in.
export async function createWallet(signedXdr: string) {
  const { func, auth } = onlyCall(signedXdr);
  if (func.type !== 'hostFunctionTypeCreateContractV2') throw new PasskeyError("That isn't a new wallet");
  const { executable, constructorArgs } = func.createContractV2;
  if (executable.type !== 'contractExecutableWasm' || hex(executable.wasmHash.value) !== WALLET_WASM) throw new PasskeyError("That isn't a wallet we know");

  const [tag, id, key] = (constructorArgs[0] ? scValToNative(constructorArgs[0]) : []) as [string?, Uint8Array?, Uint8Array?];
  if (tag !== 'Secp256r1' || !id?.length || key?.length !== 65) throw new PasskeyError('The wallet has to be held by a passkey');
  const keyId = b64(id);
  const prior = own(await readWallets(), keyId);
  if (prior && !(await creationDead(prior))) throw new PasskeyError('This passkey already has a wallet. Sign in with it instead.');

  const { hash, value } = await submit(Operation.invokeHostFunction({ func, auth }), (txHash) =>
    editWallets((w) => {
      // someone else registering the same passkey id meanwhile must not be overwritten
      if (own(w, keyId)?.txHash !== prior?.txHash) throw new PasskeyError('This passkey already has a wallet. Sign in with it instead.');
      w[keyId] = { publicKey: b64(key), txHash, createdAt: new Date().toISOString() };
    }),
  );
  const address = String(value ? scValToNative(value) : '');
  if (!isPasskeyWallet(address)) throw new Error('The network returned no wallet address');
  await editWallets((w) => {
    w[keyId] = { ...w[keyId], address };
  });
  console.log(`[passkey] wallet ${address} created (${hash})`);
  return issueSession(address);
}

// a creation that never made it on-chain, so the passkey is free to try again
async function creationDead(w: Wallet) {
  if (w.address || Date.now() - Date.parse(w.createdAt) < FORWARD_TTL_MS) return false;
  return (await rpc.getTransaction(w.txHash)).status !== 'SUCCESS';
}

// the wallet a passkey opens; finishes a creation the server didn't live to record
async function walletFor(keyId: string): Promise<(Wallet & { address: string }) | null> {
  const w = own(await readWallets(), keyId);
  if (!w) return null;
  if (w.address) return { ...w, address: w.address };
  const got = await rpc.getTransaction(w.txHash);
  if (got.status !== 'SUCCESS' || !got.returnValue) return null;
  const address = String(scValToNative(got.returnValue));
  await editWallets((all) => {
    if (all[keyId]) all[keyId].address = address;
  });
  return { ...w, address };
}

// ---- sign-in ----

// The challenge carries its own expiry and a MAC, so nothing is stored until it's used.
const macKey = () => authSeed('passkey-challenge');

// `purpose` ties an answer to one job, so one given to log in can't confirm a payment
export async function passkeyChallenge(purpose = '') {
  const body = Buffer.alloc(24);
  randomBytes(16).copy(body);
  body.writeBigUInt64BE(BigInt(Date.now() + CHALLENGE_TTL_MS), 16);
  return b64(Buffer.concat([body, createHmac('sha256', await macKey()).update(body).update(purpose).digest()]));
}

async function takeChallenge(challenge: string, purpose: string) {
  const raw = Buffer.from(challenge, 'base64url');
  if (raw.length !== 56) return false;
  const body = raw.subarray(0, 24);
  if (!timingSafeEqual(raw.subarray(24), createHmac('sha256', await macKey()).update(body).update(purpose).digest())) return false;
  return spend(body.toString('hex'), Number(body.readBigUInt64BE(16)));
}

const P256_SPKI = Buffer.from('3059301306072a8648ce3d020106082a8648ce3d030107034200', 'hex');

export const passkeySignIn = async (body: unknown) => issueSession(await provePasskey(body));

// the wallet whose passkey answered a challenge just now
export async function provePasskey(body: unknown): Promise<string> {
  let address = '';
  await checkPasskey(body, async (keyId) => {
    const wallet = await walletFor(keyId);
    if (!wallet) throw new AuthError('No RateSniper wallet uses this passkey yet. Create one first.');
    address = wallet.address;
    return wallet.publicKey;
  });
  return address;
}

const textOf = (body: unknown, k: string) => {
  const v = ((body ?? {}) as Record<string, unknown>)[k];
  return typeof v === 'string' && v.length <= 4000 ? v : '';
};

// what the browser says it was asked, by which site
export function checkClient(body: unknown, type: 'webauthn.get' | 'webauthn.create') {
  const data = Buffer.from(textOf(body, 'clientDataJSON'), 'base64url');
  let client: { type?: string; challenge?: string; origin?: string };
  try {
    client = JSON.parse(data.toString('utf8')) ?? {};
  } catch {
    throw new AuthError("That isn't a passkey sign-in");
  }
  const origin = config.clientOrigin.find((o) => o === client.origin);
  if (client.type !== type || !origin) throw new AuthError("That isn't a passkey sign-in for this site");
  return {
    data,
    origin,
    spend: async (purpose = '') => {
      if (!(await takeChallenge(String(client.challenge ?? ''), purpose))) throw new AuthError('That sign-in request has expired, try again');
    },
  };
}

// Throws unless the passkey `keyFor` names answered a challenge made for this purpose just now.
export async function checkPasskey(body: unknown, keyFor: (keyId: string) => Promise<string | null>, purpose?: string): Promise<void> {
  const authData = Buffer.from(textOf(body, 'authenticatorData'), 'base64url');
  const signature = Buffer.from(textOf(body, 'signature'), 'base64url');
  const { data: clientData, origin, spend: take } = checkClient(body, 'webauthn.get');
  if (authData.length < 37) throw new AuthError("That isn't a passkey sign-in for this site");
  // signed for our domain
  if (!authData.subarray(0, 32).equals(sha256(new URL(origin).hostname))) throw new AuthError("That isn't a passkey sign-in for this site");
  // present (1) and checked by face, fingerprint or screen lock (4): holding the phone isn't enough
  if ((authData[32] & 5) !== 5) throw new AuthError('Your device has to check it is you. Turn on a screen lock and try again.');

  const publicKey = await keyFor(textOf(body, 'keyId'));
  if (!publicKey) throw new AuthError("That isn't the passkey you set up here");
  const key = createPublicKey({ key: Buffer.concat([P256_SPKI, Buffer.from(publicKey, 'base64url')]), format: 'der', type: 'spki' });
  if (!verify('sha256', Buffer.concat([authData, sha256(clientData)]), key, signature)) throw new AuthError("This passkey's signature didn't check out");
  await take(purpose);
}

// ---- money ----

export const toStroops = (xlm: string) => {
  const [whole, frac = ''] = xlm.split('.');
  return BigInt(whole) * 10_000_000n + BigInt(frac.padEnd(7, '0').slice(0, 7));
};

const transferOp = (from: string, to: string, xlm: string, auth?: xdr.SorobanAuthorizationEntry[]) =>
  Operation.invokeContractFunction({
    contract: XLM_CONTRACT,
    function: 'transfer',
    args: [new Address(from).toScVal(), new Address(to).toScVal(), nativeToScVal(toStroops(xlm), { type: 'i128' })],
    auth,
  });

const hostFunctionOf = ({ body }: xdr.Operation) => {
  if (body.type !== 'invokeHostFunction') throw new Error('not a contract call');
  return body.invokeHostFunctionOp.hostFunction;
};
export const callOf = (op: xdr.Operation) => hostFunctionOf(op).toXDR('base64');

// which contract, function and arguments, however the call is wrapped
const argsOf = (f: xdr.HostFunction | xdr.SorobanAuthorizedFunction) => {
  if (f.type === 'hostFunctionTypeInvokeContract') return f.invokeContract.toXDR('base64');
  if (f.type === 'sorobanAuthorizedFunctionTypeContractFn') return f.contractFn.toXDR('base64');
  throw new Error('not a contract call');
};

export async function passkeyBalance(address: string): Promise<number> {
  const res = await rpc.getSACBalance(address, Asset.native(), Networks.TESTNET);
  return Number(res.balanceEntry?.amount ?? 0) / 1e7;
}

// what the app has to ask the passkey to sign
export const depositCall = (from: string, to: string, xlm: string) => ({ contract: XLM_CONTRACT, from, to, amount: toStroops(xlm).toString() });

// Submits a signed deposit, but only if it's exactly this transfer and nothing else.
export async function submitPasskeyTransfer(signedXdr: string, from: string, to: string, xlm: string, beforeSend: (hash: string) => Promise<void>) {
  const { func, auth } = onlyCall(signedXdr);
  return submitSigned(func, transferOp(from, to, xlm, auth), beforeSend);
}

// The same for a deposit into the escrow contract, which makes that transfer itself.
export async function submitPasskeyEscrow(
  signedXdr: string,
  build: (auth?: xdr.SorobanAuthorizationEntry[]) => xdr.Operation,
  t: { from: string; contract: string; xlm: string },
  beforeSend: (hash: string) => Promise<void>,
) {
  const { func, auth } = onlyCall(signedXdr, transferOp(t.from, t.contract, t.xlm));
  return submitSigned(func, build(auth), beforeSend);
}

async function submitSigned(func: xdr.HostFunction, op: xdr.Operation, beforeSend: (hash: string) => Promise<void>) {
  if (func.toXDR('base64') !== callOf(op)) throw new PasskeyError("The signed transaction doesn't match this snipe's deposit");
  let sentHash: string | undefined;
  try {
    return (
      await submit(op, async (hash) => {
        await beforeSend(hash);
        sentHash = hash;
      })
    ).hash;
  } catch (err) {
    if (sentHash && (await txSucceeded(sentHash).catch(() => null)) === true) return sentHash;
    // never sent: whoever asked had a reason of their own to stop it
    if (!sentHash && err instanceof NotSent) throw new PasskeyError(err.message);
    // sent but unanswered: the worker keeps looking for it
    if (sentHash && !(err instanceof PasskeyError)) throw new PasskeyError("Your deposit is still confirming. It'll show up here in a minute or two.");
    throw new PasskeyError(`Deposit was rejected: ${describe(err).split('\n')[0].slice(0, 200)}`);
  }
}

// Second half of a refund: Fystack can't pay a C… address, so it pays the relay and
// the relay passes the same amount on.
export const FORWARD_TTL_MS = (TX_TTL_SEC + 30) * 1000;
export async function forwardXlm(to: string, xlm: string, beforeSend: (hash: string) => Promise<void>) {
  return (await submit(transferOp(await relayAddress(), to, xlm), beforeSend)).hash;
}

// The same from the payout account, when the family couldn't be paid and the deposit goes home.
export async function returnXlm(to: string, xlm: string, beforeSend: (hash: string) => Promise<void>) {
  const key = await settlementKey();
  if (!key) throw new Error('No key for the payout account');
  return (await submit(transferOp(key.publicKey(), to, xlm), beforeSend, async () => key)).hash;
}
