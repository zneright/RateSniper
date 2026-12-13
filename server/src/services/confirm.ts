import { createPublicKey } from 'node:crypto';
import { config } from '../config.js';
import { readDoc, updateDoc } from '../db.js';
import { AuthError, proveWallet } from './auth.js';
import { tl } from '../i18n.js';
import { notifyOwner } from './telegram.js';
import { checkClient, checkPasskey, isPasskeyWallet, passkeyChallenge } from './passkey.js';

// A passkey wallet asks for the passkey on every payment by itself. A Google or email wallet signs
// without asking, so its owner adds a passkey here, and every deposit needs an answer from it.

interface Confirm {
  keyId: string;
  publicKey: string;
  since: string;
  // a lost passkey can be replaced from this time on, for two days
  resetAt?: string;
}
type Confirms = Record<string, Confirm>;

const RESET_WAIT_MS = 24 * 3_600_000;
const RESET_OPEN_MS = 48 * 3_600_000;
const sinceReset = (k: Confirm | null) => (k?.resetAt ? Date.now() - Date.parse(k.resetAt) : NaN);

const edit = <R>(change: (all: Confirms) => R) => updateDoc<Confirms, R>('confirm-passkeys', config.confirmFile, {}, change);

export async function confirmOf(owner: string): Promise<Confirm | null> {
  const all = (await readDoc<Confirms>('confirm-passkeys', config.confirmFile)) ?? {};
  return Object.hasOwn(all, owner) ? all[owner] : null;
}

export const PASSKEY_FIRST = { error: 'Set up a passkey on your Profile first. It confirms every snipe you send.', code: 'passkey' } as const;

// true when this wallet still has to add one before it can send
export const missingPasskey = async (owner: string) => !isPasskeyWallet(owner) && !(await confirmOf(owner));

const forDeposit = (snipeId: string) => `deposit:${snipeId}`;
const forNew = (owner: string) => `register:${owner}`;

// asked along with the payment to sign, and only good for that snipe
export async function depositChallenge(owner: string, snipeId: string) {
  const key = await confirmOf(owner);
  return key && { keyId: key.keyId, challenge: await passkeyChallenge(forDeposit(snipeId)) };
}

export async function confirmed(owner: string, answer: unknown, snipeId?: string): Promise<boolean> {
  const key = await confirmOf(owner);
  if (!key) return false;
  await checkPasskey(answer, async (keyId) => (keyId === key.keyId ? key.publicKey : null), snipeId ? forDeposit(snipeId) : undefined);
  return true;
}

export const newPasskeyChallenge = (owner: string) => passkeyChallenge(forNew(owner));

// A stolen login can't add one: the wallet signs for the first, and the old passkey for the next.
export async function setPasskey(owner: string, body: Record<string, unknown>): Promise<void> {
  if (isPasskeyWallet(owner)) throw new AuthError('This wallet already uses a passkey');
  const made = (body.passkey ?? {}) as Record<string, unknown>;
  const keyId = typeof made.keyId === 'string' ? made.keyId : '';
  if (!/^[\w-]{16,1400}$/.test(keyId)) throw new AuthError("That isn't a passkey");
  const publicKey = rawKey(made.publicKey);
  const client = checkClient(made, 'webauthn.create');

  const old = await confirmOf(owner);
  const waited = sinceReset(old) >= 0 && sinceReset(old) < RESET_OPEN_MS;
  const proof = (body.proof ?? {}) as Record<string, unknown>;
  const allowed =
    old && !waited ? await confirmed(owner, proof) : typeof proof.transaction === 'string' && (await proveWallet(proof.transaction.slice(0, 20_000))) === owner;
  if (!allowed) throw new AuthError("This wallet's signature didn't check out");
  await client.spend(forNew(owner));

  await edit((all) => {
    const now = Object.hasOwn(all, owner) ? all[owner] : undefined;
    if (now?.keyId !== old?.keyId) throw new AuthError('Your passkey was just changed somewhere else');
    all[owner] = { keyId, publicKey, since: new Date().toISOString() };
  });
}

// The device is gone and so is the passkey. The wait gives the real owner time to notice and stop it.
export async function askReset(owner: string, proof: unknown): Promise<void> {
  const p = (proof ?? {}) as Record<string, unknown>;
  if (typeof p.transaction !== 'string' || (await proveWallet(p.transaction.slice(0, 20_000))) !== owner) throw new AuthError("This wallet's signature didn't check out");
  const asked = await edit((all) => {
    const key = Object.hasOwn(all, owner) ? all[owner] : null;
    // asking again doesn't restart a wait that's under way
    if (!key || sinceReset(key) < RESET_OPEN_MS) return false;
    key.resetAt = new Date(Date.now() + RESET_WAIT_MS).toISOString();
    return true;
  });
  if (asked) void notifyOwner(owner, (lang) => `<b>${tl(lang, 'Someone asked to replace your passkey')}</b>\n${tl(lang, "It can be replaced in 24 hours. If it wasn't you, open your Profile in RateSniper and stop it.")}`);
}

export async function stopReset(owner: string): Promise<void> {
  await edit((all) => {
    if (Object.hasOwn(all, owner)) delete all[owner].resetAt;
  });
}

// the browser hands the key over as SPKI; we keep the bare P-256 point like the wallets do
function rawKey(spki: unknown): string {
  try {
    const key = createPublicKey({ key: Buffer.from(String(spki), 'base64url'), format: 'der', type: 'spki' });
    if (key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') throw new Error('curve');
    return key.export({ format: 'der', type: 'spki' }).subarray(-65).toString('base64url');
  } catch {
    throw new AuthError("That isn't a passkey we can check. Try another device.");
  }
}
