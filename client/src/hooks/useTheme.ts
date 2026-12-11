import { useCallback, useEffect, useState } from 'react';

export type Theme = 'light' | 'dark';

const KEY = 'rs:theme';

function current(): Theme {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

// index.html sets the class before paint; this keeps it in sync and remembers the choice.
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(current);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const follow = () => {
      if (localStorage.getItem(KEY)) return;
      const next = mq.matches ? 'dark' : 'light';
      document.documentElement.classList.toggle('dark', next === 'dark');
      setTheme(next);
      window.dispatchEvent(new Event('rs:theme'));
    };
    // other components using this hook toggle too; keep every copy in step
    const sync = () => setTheme(current());
    mq.addEventListener('change', follow);
    window.addEventListener('rs:theme', sync);
    return () => {
      mq.removeEventListener('change', follow);
      window.removeEventListener('rs:theme', sync);
    };
  }, []);

  const toggle = useCallback(() => {
    const next: Theme = current() === 'dark' ? 'light' : 'dark';
    const apply = () => {
      document.documentElement.classList.toggle('dark', next === 'dark');
      localStorage.setItem(KEY, next);
      setTheme(next);
      window.dispatchEvent(new Event('rs:theme'));
    };
    // cross-fade where the browser supports it; a plain swap everywhere else
    const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    if (doc.startViewTransition && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) doc.startViewTransition(apply);
    else apply();
  }, []);

  return [theme, toggle] as const;
}
