import { useLayoutEffect } from 'react';
import { t } from '../i18n';
import { hideIntro, showIntro } from '../lib/intro';

// Full-screen loading: the intro from index.html stays up for as long as this is on screen.
export function Loading({ label = t('Loading') }: { label?: string }) {
  useLayoutEffect(() => {
    showIntro();
    return hideIntro;
  }, []);
  return (
    <div role="status" className="min-h-screen bg-bg">
      <span className="sr-only">{label}</span>
    </div>
  );
}
