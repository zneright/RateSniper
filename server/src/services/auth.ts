import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { Horizon, Keypair, Networks, StrKey, WebAuth } from '@stellar/stellar-sdk';
import { config } from '../config.js';
import { readDoc, updateDoc } from '../db.js';
import { authSeed } from './treasury.js';

// Sign-in proof, SEP-10 style: the server signs a challenge transaction, the
// wallet adds its own signature, and we check that signature against the
// account's signers on Horizon. Nothing is ever submitted.

const HOME_DOMAIN = 'rate-sniper.vercel.app';
const WEB_AUTH_DOMAIN = 'ratesniper-api.onrender.com';
const CHALLENGE_TTL_SEC = 300;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

export class AuthError extends Error {}

let keys: Promise<{ signer: Keypair; hmac: Buffer }> | null = null;
function serverKeys() {
  keys ??= Promise.all([authSeed('auth-signer'), authSeed('auth-session')]).then(([s, h]) => ({
    signer: Keypair.fromRawEd25519Seed(s),
    hmac: h,
  }));
  return keys;
}

const horizon = new Horizon.Server(config.payout.horizonUrl);

export async function buildChallenge(account: string) {
  if (!StrKey.isValidEd25519PublicKey(account)) throw new AuthError('account must be a Stellar address');
  const { signer } = await serverKeys();
  const transaction = WebAuth.buildChallengeTx(signer, account, HOME_DOMAIN, CHALLENGE_TTL_SEC, Networks.TESTNET, WEB_AUTH_DOMAIN);
  return { transaction, networkPassphrase: Networks.TESTNET };
}

// Keys that can sign for the account, and how much weight it takes to move its money. A key that
// couldn't make a payment on its own can't log in on its own either.
// A fresh account that isn't on-chain yet is just its own key.
async function signersOf(account: string) {
  try {
    const acc = await horizon.loadAccount(account);
    return { threshold: Math.max(1, acc.thresholds.med_threshold), signers: acc.signers.filter((s) => s.weight > 0 && s.type === 'ed25519_public_key') };
  } catch (err) {
    if ((err as { response?: { status?: number } })?.response?.status === 404) return { threshold: 1, signers: [{ key: account, weight: 1, type: 'ed25519_public_key' }] };
    throw err;
  }
}

// Signed challenges and passkey answers work once, so a copied one is worthless.
const spent = new Map<string, number>();
export function spend(id: string, expires: number): boolean {
  const now = Date.now();
  for (const [k, t] of spent) if (t < now) spent.delete(k);
  if (expires < now || spent.has(id)) return false;
  spent.set(id, expires);
  return true;
}

export const verifyChallenge = async (signedXdr: string) => issueSession(await proveWallet(signedXdr));

// the wallet that signed this challenge just now
export async function proveWallet(signedXdr: string): Promise<string> {
  const { signer } = await serverKeys();
  let account: string;
  let id: string;
  try {
    const read = WebAuth.readChallengeTx(signedXdr, signer.publicKey(), Networks.TESTNET, HOME_DOMAIN, WEB_AUTH_DOMAIN);
    account = read.clientAccountID;
    id = Buffer.from(read.tx.hash()).toString('hex');
  } catch (err) {
    throw new AuthError(`That sign-in request is no longer valid: ${(err as Error).message}`);
  }
  const { threshold, signers } = await signersOf(account);
  let found: string[] = [];
  try {
    found = WebAuth.verifyChallengeTxThreshold(signedXdr, signer.publicKey(), Networks.TESTNET, threshold, signers, HOME_DOMAIN, WEB_AUTH_DOMAIN);
  } catch {
    found = [];
  }
  if (found.length === 0) throw new AuthError("This wallet's signature didn't check out");
  // a little past its own deadline, which the check above allows for slow clocks
  if (!spend(id, Date.now() + 2 * CHALLENGE_TTL_SEC * 1000)) throw new AuthError('That sign-in request was already used, try again');
  return account;
}

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');

export async function issueSession(account: string) {
  const { hmac } = await serverKeys();
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const body = b64(JSON.stringify({ a: account, e: expiresAt, n: randomBytes(9).toString('base64url') }));
  const sig = b64(createHmac('sha256', hmac).update(body).digest());
  return { token: `${body}.${sig}`, account, expiresAt: new Date(expiresAt).toISOString() };
}

// ---- logged out sessions: remembered until they would have run out anyway ----

type Revoked = Record<string, number>;
const RELOAD_MS = 60_000;
let revoked: { list: Revoked; at: number } | null = null;

async function revokedList(): Promise<Revoked> {
  // read again now and then, in case another server took the logout during a deploy
  if (!revoked || Date.now() - revoked.at > RELOAD_MS) {
    const list = (await readDoc<Revoked>('revoked', config.revokedFile)) ?? {};
    revoked = { list: { ...revoked?.list, ...list }, at: Date.now() };
  }
  return revoked.list;
}

const tokenOf = (req: Request) => {
  const header = req.headers.authorization ?? '';
  return header.startsWith('Bearer ') ? header.slice(7) : '';
};
const bodyId = (token: string) => createHash('sha256').update(token.split('.')[0]).digest('base64url');

export async function endSession(req: Request): Promise<void> {
  if (!(await sessionAccount(req))) return;
  const id = bodyId(tokenOf(req));
  const until = Date.now() + SESSION_TTL_MS;
  (await revokedList())[id] = until;
  await updateDoc<Revoked, void>('revoked', config.revokedFile, {}, (all) => {
    for (const [k, t] of Object.entries(all)) if (t < Date.now()) delete all[k];
    all[id] = until;
  });
}

// the wallet address a request has proven it controls, or null
export async function sessionAccount(req: Request): Promise<string | null> {
  const token = tokenOf(req);
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const { hmac } = await serverKeys();
  const want = createHmac('sha256', hmac).update(body).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  if (Object.hasOwn(await revokedList(), bodyId(token))) return null;
  try {
    const { a, e } = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { a: string; e: number };
    return typeof a === 'string' && typeof e === 'number' && e > Date.now() ? a : null;
  } catch {
    return null;
  }
}

export async function canActFor(req: Request, owner: string): Promise<boolean> {
  return (await sessionAccount(req)) === owner;
}

export const NEEDS_SIGN_IN = { error: 'Confirm it is your wallet to continue', code: 'auth' } as const;
