import { useState } from 'react';
import { useIdCheck } from '../hooks/useIdCheck';
import type { ProfileState } from '../hooks/useProfile';
import { t } from '../i18n';
import type { Identity } from '../lib/api';
import { passkeysSupported } from '../lib/passkey';
import { countryName, PAIR_BY_ID } from '../lib/pairs';
import type { Pair } from '../lib/types';
import { walletErrorText } from '../lib/walletErrors';
import { Icon } from './Icon';
import { StartCheck } from './IdCheck';
import { Modal } from './Modal';
import { Button } from './ui';

// What's still missing before this snipe can be made: the ID check for a QR payout, then the passkey.
export function SendGate({ pair, identity, state, onGo, onCancel }: { pair: Pair; identity: Identity | null; state: ProfileState; onGo: (demoId: boolean) => void; onCancel: () => void }) {
  const [demoId, setDemoId] = useState(false);
  const [idDone, setIdDone] = useState(!identity || identity.markets[pair] === 'APPROVED');

  const next = (demo: boolean) => {
    if (state.account?.passkey.set) return onGo(demo);
    setDemoId(demo);
    setIdDone(true);
  };

  if (!idDone) {
    return (
      <Modal key="id" title="Verify your ID first" onClose={onCancel}>
        <IdStep pair={pair} identity={identity!} onNext={next} onCancel={onCancel} />
      </Modal>
    );
  }
  return (
    <Modal key="passkey" title="Add a passkey" onClose={onCancel}>
      <PasskeyStep state={state} onDone={() => onGo(demoId)} onCancel={onCancel} />
    </Modal>
  );
}

function IdStep({ pair, identity, onNext, onCancel }: { pair: Pair; identity: Identity; onNext: (demoId: boolean) => void; onCancel: () => void }) {
  const check = useIdCheck(pair, identity);
  const status = check.id?.markets[pair];
  const country = countryName(PAIR_BY_ID[pair]);

  if (status === 'REJECTED') {
    return (
      <>
        <p className="mt-2 text-[14px] leading-relaxed text-negative">{t("Your ID check wasn't accepted for {country}", { country })}</p>
        <p className="mt-1 text-[14px] leading-relaxed text-muted">{t("You can't send there by QR code. A Stellar address still works.")}</p>
        <Button type="button" className="mt-5 w-full" onClick={onCancel}>
          {t('Close')}
        </Button>
      </>
    );
  }
  if (status === 'APPROVED') {
    return (
      <>
        <p className="mt-4 flex items-center gap-2 text-[14px] font-medium text-positive">
          <Icon name="check" className="size-4" /> {t('Your ID is checked for {country}', { country })}
        </p>
        <Button type="button" variant="primary" className="mt-5 w-full" onClick={() => onNext(false)}>
          {t('Continue')}
        </Button>
      </>
    );
  }
  return (
    <>
      <p className="mt-2 text-[14px] leading-relaxed text-muted">{t('You do this once. Gaian, who pays your family, needs it before you can send by QR code.')}</p>
      <StartCheck check={check} className="mt-5" />
      <div className="mt-4 space-y-2 border-t border-line pt-4">
        {check.id?.shared && (
          <>
            <p className="text-xs leading-relaxed text-muted">{t('Just trying it out? The demo ID is shared, and this snipe will say it was used.')}</p>
            <Button type="button" className="w-full" onClick={() => onNext(true)}>
              {t('Use demo ID')}
            </Button>
          </>
        )}
        <Button type="button" variant="ghost" className="w-full" onClick={onCancel}>
          {t('Cancel')}
        </Button>
      </div>
    </>
  );
}

function PasskeyStep({ state, onDone, onCancel }: { state: ProfileState; onDone: () => void; onCancel: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const supported = passkeysSupported();

  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      await state.setUpPasskey();
      onDone();
    } catch (err) {
      setError(walletErrorText(err));
      setBusy(false);
    }
  };

  return (
    <>
      <p className="mt-2 text-[14px] leading-relaxed text-muted">{t('You confirm every snipe with your face, fingerprint or screen lock, so nobody can make one from your open account.')}</p>
      {supported ? (
        <p className="mt-2 text-[14px] leading-relaxed text-muted">{t('Your device asks twice this time: once to add the passkey, once to confirm this snipe.')}</p>
      ) : (
        <p className="mt-2 text-[14px] text-warn">{t("This browser doesn't support passkeys.")}</p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-[13px] text-negative">
          {t(error)}
        </p>
      )}
      <Button type="button" variant="primary" className="mt-5 w-full" loading={busy} disabled={!supported} onClick={() => void add()}>
        {t('Add passkey')}
      </Button>
      <Button type="button" variant="ghost" className="mt-2 w-full" disabled={busy} onClick={onCancel}>
        {t('Cancel')}
      </Button>
    </>
  );
}
