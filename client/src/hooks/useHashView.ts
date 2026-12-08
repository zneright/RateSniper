import { useCallback, useEffect, useState } from 'react';

export type View = 'vault' | 'new' | 'snipes';

const VIEWS: View[] = ['vault', 'new', 'snipes'];

function read(): View {
  const v = window.location.hash.replace(/^#\/?/, '') as View;
  return VIEWS.includes(v) ? v : 'vault';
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
