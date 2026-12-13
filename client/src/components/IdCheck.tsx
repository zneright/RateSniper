import type { IdCheckState } from '../hooks/useIdCheck';
import { t } from '../i18n';
import { Button, Spinner } from './ui';

// The button that opens Gaian's check page, and what to know before pressing it.
export function StartCheck({ check, className }: { check: IdCheckState; className?: string }) {
  return (
    <div className={className}>
      {check.link ? (
        <a
          href={check.link}
          target="_blank"
          rel="noopener noreferrer"
          className="press inline-flex h-10 w-full items-center justify-center rounded-full bg-accent px-5 text-sm font-medium text-white hover:brightness-110"
        >
          {t('Open the check')} ↗
        </a>
      ) : (
        <Button type="button" variant="primary" className="w-full" loading={check.busy} onClick={() => void check.start()}>
          {t('Verify now')}
        </Button>
      )}
      {check.waiting && (
        <p className="mt-3 flex items-center gap-2 text-[13px] text-muted">
          <Spinner className="size-3" /> {t('Waiting for your ID check')}
        </p>
      )}
      <p className="mt-3 text-xs leading-relaxed text-warn">{t('This is a test check. Pick a test result and use a sample document, never your real ID.')}</p>
      {check.problem && <p className="mt-2 text-xs text-negative">{check.problem}</p>}
    </div>
  );
}
