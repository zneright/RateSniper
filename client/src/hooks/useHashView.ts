import { useCallback, useEffect, useState } from 'react';

export type View = 'home' | 'vault' | 'new' | 'snipes';

const VIEWS: View[] = ['home', 'vault', 'new', 'snipes'];

const IN_APP = 'rs:in-app';

function read(): View {
  const v = window.location.hash.replace(/^#\/?/, '') as View;
  if (VIEWS.includes(v)) return v;
  // A bare URL is the landing page, except mid-session: sign-in sends people back to
  // the site root, and they should land in the app they were using, not the pitch.
  return sessionStorage.getItem(IN_APP) ? 'vault' : 'home';
}

export function useHashView() {
  const [view, setView] = useState<View>(read);

  useEffect(() => {
    const onHash = () => setView(read());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const go = useCallback((next: View) => {
    if (next === 'home') sessionStorage.removeItem(IN_APP);
    window.location.hash = `/${next}`;
    window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    if (view !== 'home') sessionStorage.setItem(IN_APP, '1');
  }, [view]);

  return [view, go] as const;
}
