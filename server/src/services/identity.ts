import { config } from '../config.js';
import { readDoc, updateDoc } from '../db.js';
import type { Pair } from '../types.js';
import { gaian } from './gaian.js';
import { PAYABLE, countryCode } from './qr.js';

// Gaian checks the ID of whoever sends. Each wallet gets its own Gaian user, and they approve it
// country by country. We only keep which user belongs to which wallet: the documents go straight
// to their check page and never reach this server.

export type IdStatus = 'NOT_STARTED' | 'PENDING' | 'APPROVED' | 'REJECTED';
type Markets = Partial<Record<Pair, IdStatus>>;
type Users = Record<string, { userId: string; since: string }>;

export class IdentityError extends Error {
  constructor(
    message: string,
    // nobody could tell, as opposed to a clear no
    public unknown = false,
  ) {
    super(message);
  }
}

const UNKNOWN = "Couldn't look up your ID check just now. Try again in a minute.";
const REFUSED = "Your ID check wasn't accepted for this country, so you can't send there by QR code.";
const NEEDED = 'Finish your ID check before sending by QR code.';

// On the demo, someone who hasn't done a check can choose to send under one shared test user.
const sharedUser = () => (config.demo && config.gaian.userId) || null;

const userOf = async (owner: string) => {
  const users = (await readDoc<Users>('gaian-users', config.gaianUsersFile)) ?? {};
  return Object.hasOwn(users, owner) ? users[owner].userId : null;
};

const path = (userId: string, rest: string) => `/api/v2/users/${encodeURIComponent(userId)}/${rest}`;

async function marketsOf(userId: string): Promise<Markets> {
  const r = await gaian('GET', path(userId, 'markets'));
  if (!r.ok || !r.data?.markets) throw new IdentityError(UNKNOWN, true);
  const read = (pair: Pair): IdStatus => {
    const s = r.data.markets[countryCode(pair) ?? '']?.status;
    // a status we don't know is never a yes
    return s === 'APPROVED' || s === 'REJECTED' || s === 'NOT_STARTED' ? s : 'PENDING';
  };
  return Object.fromEntries(PAYABLE.map((p) => [p, read(p)]));
}

export async function identityOf(owner: string): Promise<{ markets: Markets; shared: boolean }> {
  const userId = await userOf(owner);
  const markets = userId ? await marketsOf(userId) : Object.fromEntries(PAYABLE.map((p) => [p, 'NOT_STARTED' as const]));
  return { markets, shared: Boolean(sharedUser()) };
}

// The page where this wallet's owner does the check. Asking again gives the same page.
export function startCheck(owner: string): Promise<{ url: string | null }> {
  // asked twice at once, Gaian opens two different pages
  const running = starting.get(owner) ?? openCheck(owner).finally(() => starting.delete(owner));
  starting.set(owner, running);
  return running;
}
const starting = new Map<string, Promise<{ url: string | null }>>();

async function openCheck(owner: string): Promise<{ url: string | null }> {
  let userId = await userOf(owner);
  if (!userId) {
    const made = await gaian('POST', '/api/v2/users');
    if (!made.ok || typeof made.data?.userId !== 'string') throw new IdentityError("Couldn't start your ID check just now. Try again in a minute.", true);
    // two tabs can get here together, and the first one counts
    userId = await updateDoc<Users, string>('gaian-users', config.gaianUsersFile, {}, (all) => {
      if (!Object.hasOwn(all, owner)) all[owner] = { userId: made.data.userId, since: new Date().toISOString() };
      return all[owner].userId;
    });
  }
  const link = await gaian('POST', path(userId, 'kyc-url'));
  // already handed in: nothing left to open
  if (link.status === 409) return { url: null };
  const url = URL.canParse(String(link.data?.url)) ? new URL(link.data.url) : null;
  if (url?.protocol !== 'https:') throw new IdentityError("Couldn't start your ID check just now. Try again in a minute.", true);
  return { url: url.href };
}

// Whose name a payout goes out under. Throws if this wallet may not send to this country.
// `demoId`: they chose the shared one for this snipe.
export async function senderFor(owner: string, pair: Pair, demoId: boolean): Promise<{ userId: string; shared: boolean }> {
  const own = await userOf(owner);
  const status = own ? (await marketsOf(own))[pair] : 'NOT_STARTED';
  if (own && status === 'APPROVED') return { userId: own, shared: false };
  // a no from Gaian is a no: the shared user is for people who haven't been checked
  if (status === 'REJECTED') throw new IdentityError(REFUSED);
  const shared = demoId ? sharedUser() : null;
  if (!shared) throw new IdentityError(NEEDED);
  return { userId: shared, shared: true };
}
