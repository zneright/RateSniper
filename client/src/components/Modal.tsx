import { useEffect, useRef, type ReactNode } from 'react';
import { t } from '../i18n';

// The browser's own dialog element: it traps focus and closes on Escape.
// Without onClose there is no way out but the buttons inside.
export function Modal({ title, onClose, children }: { title: string; onClose?: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="modal-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose?.();
      }}
      // some browsers close on a second Escape even when the first was refused
      onClose={() => (onClose ? onClose() : ref.current?.showModal())}
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-0 text-fg backdrop:bg-black/50"
    >
      <div className="p-6">
        <h2 id="modal-title" className="text-[20px] font-bold tracking-tight">
          {t(title)}
        </h2>
        {children}
      </div>
    </dialog>
  );
}
