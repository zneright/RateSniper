import { getLang } from '../i18n';
import type { Pair } from './types';

export interface PairInfo {
  id: Pair;
  base: string;
  quote: string;
  decimals: number;
  prefix: string;
  banks: string[];
  // where the family is; XLM/USD has no country
  country?: string;
  // apps that show a payment QR code our payout partner can pay
  qrApps?: string;
}

export const PAIRS: PairInfo[] = [
  { id: 'USD/PHP', base: 'USD', quote: 'PHP', country: 'PH', decimals: 3, prefix: '₱', banks: ['GCash', 'Maya', 'BDO', 'BPI', 'UnionBank'], qrApps: 'GCash, Maya' },
  { id: 'USD/BRL', base: 'USD', quote: 'BRL', country: 'BR', decimals: 4, prefix: 'R$', banks: ['Nubank', 'Itaú', 'Bradesco', 'Banco do Brasil', 'Caixa'], qrApps: 'Nubank, Itaú' },
  { id: 'USD/ARS', base: 'USD', quote: 'ARS', country: 'AR', decimals: 2, prefix: 'AR$', banks: ['Mercado Pago', 'Ualá', 'Galicia', 'Santander', 'BBVA'], qrApps: 'Mercado Pago, Ualá' },
  { id: 'USD/PEN', base: 'USD', quote: 'PEN', country: 'PE', decimals: 4, prefix: 'S/', banks: ['Yape', 'Plin', 'BCP', 'Interbank', 'BBVA'], qrApps: 'Yape, Plin' },
  { id: 'USD/COP', base: 'USD', quote: 'COP', country: 'CO', decimals: 2, prefix: 'COL$', banks: ['Nequi', 'Daviplata', 'Bancolombia', 'Davivienda'], qrApps: 'Nequi, Bancolombia' },
  { id: 'USD/TRY', base: 'USD', quote: 'TRY', country: 'TR', decimals: 4, prefix: '₺', banks: ['Ziraat', 'Garanti BBVA', 'İş Bankası', 'Papara'] },
  { id: 'USD/MXN', base: 'USD', quote: 'MXN', country: 'MX', decimals: 4, prefix: 'MX$', banks: ['BBVA', 'Banorte', 'Santander', 'Mercado Pago'] },
  { id: 'USD/INR', base: 'USD', quote: 'INR', country: 'IN', decimals: 3, prefix: '₹', banks: ['UPI', 'SBI', 'HDFC Bank', 'ICICI Bank'] },
  { id: 'USD/NGN', base: 'USD', quote: 'NGN', country: 'NG', decimals: 2, prefix: '₦', banks: ['OPay', 'PalmPay', 'GTBank', 'Access Bank', 'Zenith Bank'] },
  { id: 'USD/KES', base: 'USD', quote: 'KES', country: 'KE', decimals: 3, prefix: 'KSh', banks: ['M-Pesa', 'Equity Bank', 'KCB', 'Co-op Bank'] },
  { id: 'XLM/USD', base: 'XLM', quote: 'USD', decimals: 4, prefix: '$', banks: ['US ACH', 'Wire'] },
];

export const PAIR_BY_ID = Object.fromEntries(PAIRS.map((p) => [p.id, p])) as Record<Pair, PairInfo>;

// the browser already knows every country and currency in the user's language
export function named(type: 'region' | 'currency', code: string) {
  try {
    return new Intl.DisplayNames([getLang(), 'en'], { type }).of(code) ?? code;
  } catch {
    return code;
  }
}

export const countryName = (p: PairInfo) => (p.country ? named('region', p.country) : 'Stellar (XLM)');
export const pairName = (p: PairInfo) => `${p.base === 'XLM' ? 'Stellar Lumens' : named('currency', p.base)} → ${named('currency', p.quote)}`;

// a sensible first pick; people change it in one tap
export const defaultPair = (): Pair => ({ es: 'USD/COP', tr: 'USD/TRY' } as Record<string, Pair>)[getLang()] ?? 'USD/PHP';
