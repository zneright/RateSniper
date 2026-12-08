import type { RatesSnapshot, Snipe, SnipeDraft } from './types';

const BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  });

  const body = await res.json().catch(() => null);
  if (!res.ok) {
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
  payout: { provider: 'fystack' | 'stellar-testnet'; treasury?: { address: string } };
}

export const getHealth = () => api<Health>('/api/health');

export const getRates = () => api<RatesSnapshot>('/api/rates');

export const listSnipes = (owner: string) => api<Snipe[]>(`/api/snipes?owner=${encodeURIComponent(owner)}`);

export const createSnipe = (owner: string, draft: SnipeDraft) =>
  api<Snipe>('/api/snipes', { method: 'POST', body: JSON.stringify({ ...draft, owner }) });

export const simulateSnipe = (id: string) => api<Snipe>(`/api/snipes/${id}/simulate`, { method: 'POST' });
