import { t } from '../i18n';
import { activeAccount, authHeader, clearSession, sessionFor } from './session';
import type { HistoryRange, LocalPayout, Pair, PricePoint, QrPayee, RatesSnapshot, Snipe, SnipeDraft } from './types';

const BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
  const { timeoutMs = 15_000, ...rest } = init ?? {};
  const account = activeAccount();
  const auth = authHeader();
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...rest,
      signal: rest.signal ? AbortSignal.any([rest.signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
      headers: {
        'Content-Type': 'application/json',
        ...auth,
        ...rest.headers,
      },
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'TimeoutError') {
      throw new ApiError(t('The server took too long to answer'), 0);
    }
    throw new ApiError(t("Can't reach the RateSniper server"), 0);
  }

  const body = await res.json().catch(() => null);
  if (!res.ok) {
    // the session lapsed or was turned down: drop it so the app asks the wallet again
    if (res.status === 401 && body?.code === 'auth' && account && (auth.Authorization || !sessionFor(account))) clearSession(account);
    const msg = body && typeof body.error === 'string' ? t(body.error) : t('Request failed ({status})', { status: res.status });
    throw new ApiError(msg, res.status);
  }
  return body as T;
}

export interface Health {
  ok: boolean;
  // older servers don't say, and those have the demo buttons
  demo?: boolean;
  network: string;
  startedAt: string;
  uptimeSec: number;
  snipes: { total: number; watching: number };
  worker: { enabled: boolean; schedule: string; lastTickAt: string | null; ticks: number };
  payout: { provider: 'fystack' | 'stellar-testnet'; treasury?: { address: string }; vault?: string | null; local?: 'gaian-sandbox' | null };
}

export const getHealth = () => api<Health>('/api/health');

export const getRates = () => api<RatesSnapshot>('/api/rates');

export const getRateHistory = (pair: Pair, range: HistoryRange) =>
  api<{ points: PricePoint[] }>(`/api/rates/history?pair=${encodeURIComponent(pair)}&range=${range}`).then((r) => r.points);

export const checkQr = (qr: string, pair: Pair) => api<QrPayee>('/api/qr', { method: 'POST', body: JSON.stringify({ qr, pair }), timeoutMs: 30_000 });

export interface Profile {
  name: string;
  country: string;
  phone?: string;
}
export interface Account {
  profile: Profile | null;
  // false when the server can't store a phone number encrypted
  phoneAllowed: boolean;
  // builtIn: the wallet itself is a passkey wallet
  passkey: { builtIn: boolean; set: boolean; keyId?: string; since?: string; resetAt?: string };
}
export const getProfile = () => api<Account>('/api/profile');
export const saveProfile = (p: Profile) => api<Account>('/api/profile', { method: 'PUT', body: JSON.stringify(p) });
export const newPasskeyChallenge = () => api<{ challenge: string }>('/api/profile/passkey/challenge', { method: 'POST' });
export const addPasskey = (body: { passkey: { keyId: string; clientDataJSON: string; publicKey?: string }; proof: WalletProof }) =>
  api<Account>('/api/profile/passkey', { method: 'POST', body: JSON.stringify(body) });
export const resetPasskey = (proof: WalletProof) => api<Account>('/api/profile/passkey/reset', { method: 'POST', body: JSON.stringify({ proof }) });
export const stopPasskeyReset = () => api<Account>('/api/profile/passkey/reset', { method: 'DELETE' });

export type IdStatus = 'NOT_STARTED' | 'PENDING' | 'APPROVED' | 'REJECTED';
export interface Identity {
  markets: Partial<Record<Pair, IdStatus>>;
  // the demo offers a shared test ID to whoever hasn't done their own check
  shared: boolean;
}
export const getIdentity = () => api<Identity>('/api/identity', { timeoutMs: 30_000 });
export const startIdCheck = () => api<{ url: string | null }>('/api/identity', { method: 'POST', timeoutMs: 45_000 });

export const listSnipes = (owner: string) => api<Snipe[]>(`/api/snipes?owner=${encodeURIComponent(owner)}`);

export const createSnipe = (owner: string, draft: SnipeDraft) =>
  api<Snipe>('/api/snipes', { method: 'POST', body: JSON.stringify({ ...draft, owner }) });

// the transfer a passkey wallet signs; other wallets get a ready-made payment instead
export interface DepositCall {
  contract: string;
  from: string;
  to: string;
  amount: string; // stroops
  // set when the deposit goes into the escrow contract instead
  escrowId?: string;
}
// a Google or email wallet also answers with its passkey, for this snipe only
export type DepositRequest = ({ xdr: string } | { call: DepositCall }) & { confirm?: { keyId: string; challenge: string } | null };
// tells the server to look at the contract again
export const reportTakenBack = (id: string) => api<Snipe>(`/api/snipes/${id}/taken-back`, { method: 'POST', timeoutMs: 30_000 });

export const getDeposit = (id: string) => api<DepositRequest>(`/api/snipes/${id}/deposit`);

// Horizon can take a few seconds to confirm
export const submitDeposit = (id: string, signedXdr: string, confirm?: PasskeyAnswer) =>
  api<Snipe>(`/api/snipes/${id}/deposit`, { method: 'POST', body: JSON.stringify({ signedXdr, confirm }), timeoutMs: 45_000 });

// a funded snipe is refunded inside this call, which can take a Fystack round trip
export const cancelSnipe = (id: string) => api<Snipe>(`/api/snipes/${id}/cancel`, { method: 'POST', timeoutMs: 60_000 });

// a Fystack payout polls for up to ~25s on the server before answering
export const simulateSnipe = (id: string) =>
  api<Snipe>(`/api/snipes/${id}/simulate`, { method: 'POST', timeoutMs: 60_000 });

export interface TelegramStatus {
  enabled: boolean;
  bot: string | null;
  linked: boolean;
  name?: string;
  linkedAt?: string;
}

export const getTelegram = (owner: string) => api<TelegramStatus>(`/api/telegram?owner=${encodeURIComponent(owner)}`);
export const linkTelegram = (owner: string, lang = 'en') =>
  api<{ code: string; url: string; expiresInMin: number }>('/api/telegram/link', { method: 'POST', body: JSON.stringify({ owner, lang }) });
export const testTelegram = (owner: string) => api<{ ok: true }>('/api/telegram/test', { method: 'POST', body: JSON.stringify({ owner }) });
export const unlinkTelegram = (owner: string) =>
  api<{ removed: boolean }>(`/api/telegram?owner=${encodeURIComponent(owner)}`, { method: 'DELETE' });

export const authChallenge = (account: string) =>
  api<{ transaction: string; networkPassphrase: string }>('/api/auth/challenge', { method: 'POST', body: JSON.stringify({ account }) });
export const authToken = (transaction: string) =>
  api<{ token: string; account: string; expiresAt: string }>('/api/auth/token', { method: 'POST', body: JSON.stringify({ transaction }) });

// ends the login on the server as well; if that fails it still runs out within a day
export const endSession = () => void api('/api/auth/logout', { method: 'POST', keepalive: true }).catch(() => undefined);

export interface WalletSession {
  token: string;
  account: string;
  expiresAt: string;
}
export const passkeyChallenge = () => api<{ challenge: string }>('/api/passkey/challenge', { method: 'POST' });
export interface PasskeyAnswer {
  keyId: string;
  clientDataJSON: string;
  authenticatorData: string;
  signature: string;
}
export const passkeyToken = (assertion: PasskeyAnswer) =>
  api<WalletSession>('/api/passkey/token', { method: 'POST', body: JSON.stringify(assertion) });
// puts the wallet on-chain, so it waits for a ledger or two
export const createPasskeyWallet = (signedXdr: string) =>
  api<WalletSession>('/api/passkey/wallets', { method: 'POST', body: JSON.stringify({ signedXdr }), timeoutMs: 60_000 });
export const passkeyBalance = (address: string, signal?: AbortSignal) => api<{ xlm: number }>(`/api/passkey/balance/${address}`, signal && { signal });

// a fresh signature from the wallet, needed to change who gets paid
export type WalletProof = PasskeyAnswer | { transaction: string };
export type SnipeEdit = Partial<Pick<Snipe, 'targetRate' | 'recipient'>> & { sendBy?: string | null; floorRate?: number | null; proof?: WalletProof };
export const editSnipe = (id: string, patch: SnipeEdit) => api<Snipe>(`/api/snipes/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });

export const startNextMonth = (id: string) =>
  api<{ plan: Snipe; started: Snipe | null }>(`/api/snipes/${id}/next-month`, { method: 'POST', timeoutMs: 30_000 });

export interface PublicReceipt {
  id: string;
  pair: Pair;
  amount: number;
  targetRate: number;
  executedRate?: number;
  createdRate?: number;
  triggerReason: 'target' | 'deadline' | 'stop-loss';
  demo: boolean;
  funded: boolean;
  month?: number;
  createdAt: string;
  triggeredAt?: string;
  executedAt?: string;
  // the escrow contract handing the deposit to Fystack
  release?: { txHash: string; explorerUrl: string; at: string };
  // first name only
  sender?: string;
  recipient: { kind: 'stellar' | 'bank'; label: string; name?: string };
  payout: { asset: string; amount: string; provider: 'fystack' | 'stellar-testnet'; txHash?: string; explorerUrl?: string };
  local?: LocalPayout;
}
export const getReceipt = (id: string) => api<PublicReceipt>(`/api/receipts/${encodeURIComponent(id)}`);
