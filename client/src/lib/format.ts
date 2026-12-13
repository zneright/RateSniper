import { getLang, t } from '../i18n';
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

// enough to recognise an account by: its end, or the start of an email (Brazil's Pix keys)
export const maskAccount = (a: string) => (a.indexOf('@') > 0 ? `${a.slice(0, 2)}••@` : `••${a.slice(-4)}`);

export function describeRecipient(r: Recipient): string {
  if (r.kind === 'stellar') return shortAddress(r.address, 5);
  return `${r.bank} ${maskAccount(r.accountNumber)}`;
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
  return d.toLocaleString(getLang() === 'fil' ? 'fil-PH' : getLang(), {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function timeAgo(iso: string, now = Date.now()): string {
  const sec = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (sec < 5) return t('just now');
  if (sec < 60) return t('{n}s ago', { n: sec });
  const min = Math.round(sec / 60);
  if (min < 60) return t('{n}m ago', { n: min });
  const hr = Math.round(min / 60);
  if (hr < 24) return t('{n}h ago', { n: hr });
  return t('{n}d ago', { n: Math.round(hr / 24) });
}

export const STELLAR_ADDRESS_RE = /^G[A-Z2-7]{55}$/;

export interface Savings {
  pct: number;
  // in the quote currency (₱, R$), only for pairs priced per USD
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
  if (sv.value === undefined) return t('{amount} vs when you set it', { amount: formatPct(sv.pct) });
  const sign = sv.value >= 0 ? '+' : '−';
  return t('{amount} vs when you set it', { amount: `${sign}${sv.prefix}${formatAmount(Math.abs(sv.value))}` });
}

// paid on Stellar, and Gaian still has to pay the family
export const localPending = (s: Snipe) =>
  s.status === 'EXECUTED' && s.payout?.status === 'SUCCESS' && s.recipient.kind === 'bank' && Boolean(s.recipient.qr) && s.local?.status !== 'COMPLETED' && s.local?.status !== 'FAILED';

export const formatLocal = (pair: Pair, value: number | undefined) => `${PAIR_BY_ID[pair].prefix}${formatAmount(value)}`;

export const REASON_LABEL = { target: 'Target hit', deadline: 'Deadline', 'stop-loss': 'Stop-loss' } as const;
