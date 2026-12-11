import { PAIR_BY_ID } from './pairs';
import type { Pair, Recipient, Snipe } from './types';

export function formatRate(pair: Pair, value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '—';
  const { decimals } = PAIR_BY_ID[pair];
  return value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatAmount(value: number | undefined, decimals = 2): string {
  if (value === undefined || !Number.isFinite(value)) return '—';
  return value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatPct(value: number): string {
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}%`;
}

export function shortAddress(address: string, size = 4): string {
  if (address.length <= size * 2 + 3) return address;
  return `${address.slice(0, size)}…${address.slice(-size)}`;
}

export function describeRecipient(r: Recipient): string {
  if (r.kind === 'stellar') return shortAddress(r.address, 5);
  const tail = r.accountNumber.slice(-4);
  return `${r.bank} ••${tail}`;
}

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function timeAgo(iso: string, now = Date.now()): string {
  const sec = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (sec < 5) return 'just now';
  if (sec < 60) return `${sec}s ago`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.round(hr / 24)}d ago`;
}

export const STELLAR_ADDRESS_RE = /^G[A-Z2-7]{55}$/;

export interface Savings {
  pct: number;
  // in the quote currency (₱, ₺), only for pairs priced per USD
  value?: number;
  prefix?: string;
}

// What waiting was worth: the payout rate against the rate when the snipe was set.
export function savingsOf(s: Snipe): Savings | null {
  if (s.status !== 'EXECUTED' || !s.createdRate || !s.executedRate) return null;
  const info = PAIR_BY_ID[s.pair];
  const pct = ((s.executedRate - s.createdRate) / s.createdRate) * 100;
  if (info.base !== 'USD') return { pct };
  return { pct, value: s.amount * (s.executedRate - s.createdRate), prefix: info.prefix };
}

export function formatSavings(sv: Savings): string {
  if (sv.value === undefined) return `${formatPct(sv.pct)} vs when you set it`;
  const sign = sv.value >= 0 ? '+' : '−';
  return `${sign}${sv.prefix}${formatAmount(Math.abs(sv.value))} vs when you set it`;
}

export const REASON_LABEL = { target: 'Target hit', deadline: 'Deadline', 'stop-loss': 'Stop-loss' } as const;
