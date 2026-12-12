import { useCallback, useEffect, useState } from 'react';

export type View = 'home' | 'vault' | 'new' | 'snipes' | 'receipt';

const VIEWS: View[] = ['home', 'vault', 'new', 'snipes'];

// Sign-in can send people back to the bare site URL. Remember, briefly, that they
// started it from inside the app so that one return lands there instead of the pitch.
const AFTER_LOGIN = 'rs:after-login';
const AFTER_LOGIN_TTL = 10 * 60_000;

export function markSigningIn() {
  sessionStorage.setItem(AFTER_LOGIN, String(Date.now()));
}

// a shared receipt link: #/r/<snipe id>
export function receiptId(): string | null {
  return window.location.hash.match(/^#\/r\/([\w-]{8,80})$/)?.[1] ?? null;
}

function read(): View {
  if (receiptId()) return 'receipt';
  const v = window.location.hash.replace(/^#\/?/, '') as View;
  if (VIEWS.includes(v)) return v;
  const started = Number(sessionStorage.getItem(AFTER_LOGIN));
  sessionStorage.removeItem(AFTER_LOGIN);
  return started && Date.now() - started < AFTER_LOGIN_TTL ? 'vault' : 'home';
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
