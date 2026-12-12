import { activeAccount, authHeader, clearSession } from './session';
import type { HistoryRange, Pair, PricePoint, RatesSnapshot, Snipe, SnipeDraft } from './types';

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
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...rest,
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'Content-Type': 'application/json',
        ...authHeader(),
        ...rest.headers,
      },
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'TimeoutError') {
      throw new ApiError('The server took too long to answer', 0);
    }
    throw new ApiError("Can't reach the RateSniper server", 0);
  }

  const body = await res.json().catch(() => null);
  if (!res.ok) {
    // the session lapsed or was never made: drop it so the app asks the wallet again
    const account = activeAccount();
    if (res.status === 401 && body?.code === 'auth' && account) clearSession(account);
    const msg = body && typeof body.error === 'string' ? body.error : `Request failed (${res.status})`;
    throw new ApiError(msg, res.status);
  }
  return body as T;
}

export interface Health {
  ok: boolean;
  network: string;
  startedAt: string;
  uptimeSec: number;
  snipes: { total: number; watching: number };
  worker: { enabled: boolean; schedule: string; lastTickAt: string | null; ticks: number };
  payout: { provider: 'fystack' | 'stellar-testnet'; treasury?: { address: string }; vault?: string | null };
}

export const getHealth = () => api<Health>('/api/health');

export const getRates = () => api<RatesSnapshot>('/api/rates');

export const getRateHistory = (pair: Pair, range: HistoryRange) =>
  api<{ points: PricePoint[] }>(`/api/rates/history?pair=${encodeURIComponent(pair)}&range=${range}`).then((r) => r.points);

export const listSnipes = (owner: string) => api<Snipe[]>(`/api/snipes?owner=${encodeURIComponent(owner)}`);

export const createSnipe = (owner: string, draft: SnipeDraft) =>
  api<Snipe>('/api/snipes', { method: 'POST', body: JSON.stringify({ ...draft, owner }) });

export const getDepositXdr = (id: string) => api<{ xdr: string }>(`/api/snipes/${id}/deposit`).then((r) => r.xdr);

// Horizon can take a few seconds to confirm
export const submitDeposit = (id: string, signedXdr: string) =>
  api<Snipe>(`/api/snipes/${id}/deposit`, { method: 'POST', body: JSON.stringify({ signedXdr }), timeoutMs: 45_000 });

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

export type SnipeEdit = Partial<Pick<Snipe, 'targetRate' | 'recipient'>> & { sendBy?: string | null; floorRate?: number | null };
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
  executedAt?: string;
  recipient: { kind: 'stellar' | 'bank'; label: string; name?: string };
  payout: { asset: string; amount: string; provider: 'fystack' | 'stellar-testnet'; txHash?: string; explorerUrl?: string };
}
export const getReceipt = (id: string) => api<PublicReceipt>(`/api/receipts/${encodeURIComponent(id)}`);
