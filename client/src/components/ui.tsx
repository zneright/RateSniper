import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';
import { t } from '../i18n';
import type { SnipeStatus } from '../lib/types';

function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(' ');
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'sm' | 'md';
  loading?: boolean;
};

export function Button({
  variant = 'secondary',
  size = 'md',
  loading,
  className,
  children,
  disabled,
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={cx(
        'press inline-flex items-center justify-center gap-2 rounded-full font-medium whitespace-nowrap',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-1',
        'disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'h-8 px-3.5 text-[13px]' : 'h-10 px-5 text-sm',
        variant === 'primary' && 'bg-accent text-white hover:brightness-110',
        variant === 'secondary' && 'border border-line-strong bg-surface text-fg hover:border-faint hover:bg-raised',
        variant === 'ghost' && 'text-muted hover:bg-raised hover:text-fg',
        className,
      )}
    >
      {loading && <Spinner />}
      {children}
    </button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cx('size-3.5 animate-spin rounded-full border-[1.5px] border-current border-r-transparent', className)}
    />
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <section className={cx('rounded-2xl border border-line bg-surface', className)}>
      {children}
    </section>
  );
}

// shared labels pass through t(), so a plain English string here is translated automatically
const tr = (v: ReactNode) => (typeof v === 'string' ? t(v) : v);

export function CardHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 border-b border-line px-5 py-4">
      <div>
        <h2 className="text-[15px] font-semibold tracking-tight">{t(title)}</h2>
        {description && <p className="mt-0.5 text-[13px] text-muted">{tr(description)}</p>}
      </div>
      {action}
    </header>
  );
}

const STATUS_STYLES: Record<SnipeStatus, string> = {
  AWAITING_DEPOSIT: 'text-muted',
  WATCHING: 'text-info',
  EXECUTING: 'text-accent',
  EXECUTED: 'text-positive',
  FAILED: 'text-negative',
  CANCELLED: 'text-faint',
  ALERTED: 'text-positive',
};

const STATUS_LABEL: Record<SnipeStatus, string> = {
  AWAITING_DEPOSIT: 'Needs deposit',
  WATCHING: 'Watching',
  EXECUTING: 'Sending',
  EXECUTED: 'Paid',
  FAILED: 'Failed',
  CANCELLED: 'Cancelled',
  ALERTED: 'Alerted',
};

export function StatusBadge({ status }: { status: SnipeStatus }) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 text-[13px] font-medium',
        STATUS_STYLES[status],
      )}
    >
      {status !== 'EXECUTING' && <span className={cx('size-1.5 rounded-full bg-current', status === 'WATCHING' && 'animate-pulse')} />}
      {status === 'EXECUTING' && <Spinner className="size-2.5" />}
      {t(STATUS_LABEL[status])}
    </span>
  );
}

export function Field({
  label,
  hint,
  error,
  htmlFor,
  children,
}: {
  label: string;
  hint?: ReactNode;
  error?: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-[13px] font-medium text-fg/80">
        {t(label)}
      </label>
      {children}
      {error ? (
        <p className="text-xs text-negative">{t(error)}</p>
      ) : (
        hint && <p className="text-xs text-faint">{tr(hint)}</p>
      )}
    </div>
  );
}

const inputBase =
  'h-11 w-full rounded-xl border border-line-strong bg-surface px-3.5 text-[15px] text-fg placeholder:text-faint ' +
  'focus:border-accent focus:ring-3 focus:ring-accent/15 focus:outline-none aria-[invalid=true]:border-negative/60';

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...rest} className={cx(inputBase, className)} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select {...rest} className={cx(inputBase, 'appearance-none pr-9', className)}>
        {children}
      </select>
      <svg
        aria-hidden
        viewBox="0 0 16 16"
        className="pointer-events-none absolute top-1/2 right-3 size-3.5 -translate-y-1/2 text-faint"
      >
        <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
}) {
  return (
    <div className="inline-flex rounded-full bg-raised p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cx(
            'h-8 rounded-full px-3 max-[350px]:px-2.5 text-[13px] font-medium whitespace-nowrap transition-colors sm:px-3.5',
            o.value === value ? 'bg-surface text-fg shadow-[0_1px_3px_rgba(12,35,64,0.12)]' : 'text-muted hover:text-fg',
          )}
        >
          {t(o.label)}
        </button>
      ))}
    </div>
  );
}

export { cx };
