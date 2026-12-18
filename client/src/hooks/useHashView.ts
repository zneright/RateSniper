import { useCallback, useEffect, useState } from 'react';
import type { InfoPage } from '../views/Info';

export type View = 'home' | 'vault' | 'new' | 'snipes' | 'profile' | 'receipt' | InfoPage;

const INFO: InfoPage[] = ['faq', 'privacy', 'terms'];
export const isInfo = (v: View): v is InfoPage => (INFO as View[]).includes(v);

const VIEWS: View[] = ['home', 'vault', 'new', 'snipes', 'profile'];

// Sign-in can send people back to the bare site URL. Remember, briefly, that they
// started it from inside the app so that one return lands there instead of the pitch.
const AFTER_LOGIN = 'rs:after-login';
const AFTER_LOGIN_TTL = 10 * 60_000;

export function markSigningIn(to: View = 'vault') {
  sessionStorage.setItem(AFTER_LOGIN, `${Date.now()} ${to}`);
}

// a shared receipt link: #/r/<snipe id>
export function receiptId(): string | null {
  return window.location.hash.match(/^#\/r\/([\w-]{8,80})$/)?.[1] ?? null;
}

function read(): View {
  if (receiptId()) return 'receipt';
  const v = window.location.hash.replace(/^#\/?/, '') as View;
  if (VIEWS.includes(v) || isInfo(v)) return v;
  const [started, to] = (sessionStorage.getItem(AFTER_LOGIN) ?? '').split(' ');
  sessionStorage.removeItem(AFTER_LOGIN);
  if (!started || Date.now() - Number(started) >= AFTER_LOGIN_TTL) return 'home';
  return VIEWS.includes(to as View) ? (to as View) : 'vault';
}

export function useHashView() {
  const [view, setView] = useState<View>(read);

  useEffect(() => {
    const onHash = () => setView(read());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const go = useCallback((next: View) => {
    window.location.hash = `/${next}`;
    window.scrollTo({ top: 0 });
  }, []);

  return [view, go] as const;
}
