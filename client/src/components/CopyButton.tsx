import { t as tx } from '../i18n';
import { useEffect, useState } from 'react';
import { cx } from './ui';

export function CopyButton({
  value,
  label = 'Copy',
  className,
  dark,
}: {
  value: string;
  label?: string;
  className?: string;
  dark?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(t);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      // clipboard can be blocked in insecure contexts; nothing useful to do
    }
  };

  return (
    <button
      type="button"
      onClick={copy}
      className={cx(
        'inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition-colors',
        dark
          ? cx('bg-white/10 hover:bg-white/20', copied ? 'text-[#9ff0cf]' : 'text-white/85')
          : cx('border border-line-strong', copied ? 'text-positive' : 'text-muted hover:text-fg'),
        className,
      )}
    >
      <svg viewBox="0 0 16 16" className="size-3" aria-hidden>
        {copied ? (
          <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        ) : (
          <g fill="none" stroke="currentColor" strokeWidth="1.4">
            <rect x="5" y="5" width="8.5" height="8.5" rx="1.5" />
            <path d="M3 10.5V3.5A1 1 0 0 1 4 2.5h6.5" />
          </g>
        )}
      </svg>
      {copied ? tx('Copied') : tx(label)}
    </button>
  );
}
