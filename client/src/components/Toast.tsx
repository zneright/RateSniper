import { t } from '../i18n';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { cx } from './ui';

type Tone = 'ok' | 'error' | 'info';

export interface ToastInput {
  tone?: Tone;
  title: string;
  body?: string;
  link?: { href: string; label: string };
}

interface ToastItem extends ToastInput {
  id: number;
}

type Push = (t: ToastInput) => void;

const ToastContext = createContext<Push | null>(null);

export function useToast() {
  const push = useContext(ToastContext);
  if (!push) throw new Error('useToast needs a ToastProvider');
  return push;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setItems((prev) => prev.filter((t) => t.id !== id)), []);

  const push = useCallback<Push>((t) => {
    const id = nextId.current++;
    // keep the stack short, the newest matters most
    setItems((prev) => [...prev.slice(-3), { ...t, id }]);
  }, []);

  const value = useMemo(() => push, [push]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex flex-col items-center gap-2 p-4 max-lg:bottom-[calc(4rem+env(safe-area-inset-bottom))] sm:inset-x-auto sm:right-0 sm:items-end"
      >
        {items.map((t) => (
          <Toast key={t.id} item={t} onClose={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

function Toast({ item, onClose }: { item: ToastItem; onClose: (id: number) => void }) {
  const tone = item.tone ?? 'info';
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    if (hovered) return;
    const t = window.setTimeout(() => onClose(item.id), tone === 'error' ? 9000 : 6000);
    return () => window.clearTimeout(t);
  }, [hovered, tone, onClose, item.id]);

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="toast-in pointer-events-auto flex w-full max-w-sm gap-3 rounded-lg border border-line-strong bg-raised px-4 py-3 shadow-lg shadow-black/40"
    >
      <span
        aria-hidden
        className={cx(
          'mt-1.5 size-1.5 shrink-0 rounded-full',
          tone === 'ok' && 'bg-positive',
          tone === 'error' && 'bg-negative',
          tone === 'info' && 'bg-muted',
        )}
      />
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-medium">{t(item.title)}</p>
        {item.body && <p className="mt-0.5 text-[13px] break-words text-muted">{t(item.body)}</p>}
        {item.link && (
          <a
            href={item.link.href}
            target="_blank"
            rel="noreferrer"
            className="mt-1 inline-block text-[13px] text-fg underline-offset-2 hover:underline"
          >
            {t(item.link.label)} ↗
          </a>
        )}
      </div>
      <button
        type="button"
        onClick={() => onClose(item.id)}
        aria-label="Dismiss"
        className="-mr-1 h-6 shrink-0 rounded px-1.5 text-muted hover:bg-line hover:text-fg"
      >
        ×
      </button>
    </div>
  );
}
