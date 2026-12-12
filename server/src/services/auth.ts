import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { Horizon, Keypair, Networks, StrKey, WebAuth } from '@stellar/stellar-sdk';
import { config } from '../config.js';
import { derivedSeed } from './treasury.js';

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
  keys ??= Promise.all([derivedSeed('auth-signer'), derivedSeed('auth-session')]).then(([s, h]) => ({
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

export async function verifyChallenge(signedXdr: string) {
  const { signer } = await serverKeys();
  let account: string;
  try {
    ({ clientAccountID: account } = WebAuth.readChallengeTx(signedXdr, signer.publicKey(), Networks.TESTNET, HOME_DOMAIN, WEB_AUTH_DOMAIN));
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
  return issueSession(account);
}

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');

export async function issueSession(account: string) {
  const { hmac } = await serverKeys();
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const body = b64(JSON.stringify({ a: account, e: expiresAt }));
  const sig = b64(createHmac('sha256', hmac).update(body).digest());
  return { token: `${body}.${sig}`, account, expiresAt: new Date(expiresAt).toISOString() };
}

// the wallet address a request has proven it controls, or null
export async function sessionAccount(req: Request): Promise<string | null> {
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const { hmac } = await serverKeys();
  const want = createHmac('sha256', hmac).update(body).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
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
