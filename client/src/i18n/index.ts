import { useEffect, useState } from 'react';
import es from './es';
import fil from './fil';
import tr from './tr';

export type Lang = 'en' | 'es' | 'fil' | 'tr';

export const LANGS: { id: Lang; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'es', label: 'Español' },
  { id: 'fil', label: 'Filipino' },
  { id: 'tr', label: 'Türkçe' },
];

// English is the key, so a missing translation shows English instead of breaking
const DICT: Record<Exclude<Lang, 'en'>, Record<string, string>> = { es, fil, tr };

const KEY = 'rs:lang';
const EVENT = 'rs:lang';

function detect(): Lang {
  const saved = localStorage.getItem(KEY);
  if (saved && LANGS.some((l) => l.id === saved)) return saved as Lang;
  const nav = (navigator.language || 'en').toLowerCase();
  if (nav.startsWith('es')) return 'es';
  if (nav.startsWith('tr')) return 'tr';
  if (nav.startsWith('fil') || nav.startsWith('tl')) return 'fil';
  return 'en';
}

let current: Lang = detect();
document.documentElement.lang = current;

export function getLang() {
  return current;
}

export function setLang(lang: Lang) {
  current = lang;
  localStorage.setItem(KEY, lang);
  document.documentElement.lang = lang;
  window.dispatchEvent(new Event(EVENT));
}

// Messages the server fills in itself ('Not enough XLM: this snipe needs 8.16 XLM…') are
// matched back to their template, so they can be translated too.
const TEMPLATES = [
  'Not enough XLM: this snipe needs {need} XLM and your wallet has {have}',
  'Deposit was rejected: {why}',
  'Snipe is already {status}',
  "Snipe is {status}, it can't be changed now",
  "Snipe is {status}, it can't be cancelled now",
  'Payout not confirmed yet, retrying: {why}',
  'Refund failed, retrying: {why}',
  'Fystack withdrawal {status}: {why}',
  'Too many {name} requests. Try again in a few minutes.',
  'Request failed ({status})',
].map((text) => ({
  text,
  names: [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]),
  pattern: new RegExp(`^${text.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\w+\}/g, '(.+)')}$`, 's'),
}));

function fromTemplate(text: string): string | undefined {
  for (const { text: key, names, pattern } of TEMPLATES) {
    const m = text.match(pattern);
    if (m) return t(key, Object.fromEntries(names.map((n, i) => [n, m[i + 1]])));
  }
}

// t('Sent {amount}', { amount }) — works outside components too
export function t(text: string, vars?: Record<string, string | number>): string {
  // 'Deposit|noun': the part after | only tells translations apart, it's never shown
  const out = (current === 'en' ? undefined : (DICT[current][text] ?? (vars ? undefined : fromTemplate(text)))) ?? text.split('|')[0];
  return vars ? out.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : out;
}

// re-renders the caller when the language changes
export function useLang() {
  const [lang, set] = useState(current);
  useEffect(() => {
    const on = () => set(current);
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return lang;
}

// like t(), but placeholders can be elements: tn('Gets {amount} more', { amount: <b>₱5</b> })
export function tn(text: string, vars: Record<string, unknown>): unknown[] {
  return t(text)
    .split(/(\{\w+\})/)
    .map((part) => {
      const k = part.match(/^\{(\w+)\}$/)?.[1];
      return k && k in vars ? vars[k] : part;
    });
}
