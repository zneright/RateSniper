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

// t('Sent {amount}', { amount }) — works outside components too
export function t(text: string, vars?: Record<string, string | number>): string {
  // 'Deposit|noun': the part after | only tells translations apart, it's never shown
  const out = (current === 'en' ? undefined : DICT[current][text]) ?? text.split('|')[0];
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
