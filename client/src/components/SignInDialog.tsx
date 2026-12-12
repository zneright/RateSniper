import { useEffect, useRef } from 'react';
import { t } from '../i18n';
import { passkeysSupported } from '../lib/passkey';
import type { Wallet } from '../hooks/useWallet';
import { Button } from './ui';

// The browser's own dialog element: it traps focus and closes on Escape.
// onDismiss: they closed it without logging in.
export function SignInDialog({ wallet, onDismiss }: { wallet: Wallet; onDismiss: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { open, close, passkey } = wallet.signInDialog;
  const supported = passkeysSupported();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  const dismiss = () => {
    close();
    onDismiss();
  };

  const finish = async (go: () => Promise<boolean>) => {
    if (await go()) close();
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby="sign-in-title"
      // the event comes a moment late, so skip it if the window is open again by then
      onClose={() => !ref.current?.open && close()}
      onCancel={(e) => (passkey.busy ? e.preventDefault() : dismiss())}
      onClick={(e) => e.target === ref.current && !passkey.busy && dismiss()}
      className="m-auto w-[min(24rem,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-0 text-fg backdrop:bg-black/50"
    >
      <div className="p-6">
        <div className="flex items-center justify-between">
          <h2 id="sign-in-title" className="text-[20px] font-bold tracking-tight">
            {t('Log in')}
          </h2>
          <button onClick={dismiss} disabled={!!passkey.busy} aria-label={t('Close')} className="-mr-2 flex size-8 items-center justify-center rounded-full text-[20px] leading-none text-muted hover:bg-raised hover:text-fg disabled:opacity-40">
            ×
          </button>
        </div>

        <Button variant="primary" className="mt-5 w-full" disabled={!!passkey.busy || !wallet.configured} title={wallet.configured ? undefined : 'Set VITE_CAVOS_APP_ID in client/.env'} onClick={wallet.signInWithCavos}>
          {t('Continue with Google or email')}
        </Button>

        <div className="my-5 flex items-center gap-3 text-[12px] text-faint">
          <span className="h-px flex-1 bg-line" />
          {t('or')}
          <span className="h-px flex-1 bg-line" />
        </div>

        {supported ? (
          <>
            <div className="space-y-2">
              <Button className="w-full" loading={passkey.busy === 'signin'} disabled={!!passkey.busy} onClick={() => void finish(passkey.signIn)}>
                {t('Use my passkey')}
              </Button>
              <Button className="w-full" loading={passkey.busy === 'create'} disabled={!!passkey.busy} onClick={() => void finish(passkey.create)}>
                {t('Create a passkey wallet')}
              </Button>
            </div>
            <p className="mt-4 text-[13px] leading-relaxed text-muted" aria-live="polite">
              {passkey.busy === 'create'
                ? t('Your device will ask twice: once to make the passkey, once to link it to your wallet.')
                : passkey.busy === 'signin'
                  ? t('Confirm on your device.')
                  : t('Use your face, fingerprint or screen lock, no email needed. The passkey is the only key, so if you delete it the wallet is gone.')}
            </p>
          </>
        ) : (
          <p className="text-[13px] text-muted">{t("This browser doesn't support passkeys.")}</p>
        )}

        {(passkey.error ?? wallet.authError) && (
          <p role="alert" className="mt-3 text-[13px] text-negative">
            {t(passkey.error ?? wallet.authError ?? '')}
          </p>
        )}
      </div>
    </dialog>
  );
}
