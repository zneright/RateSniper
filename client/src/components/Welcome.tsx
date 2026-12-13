import { useIdCheck } from '../hooks/useIdCheck';
import type { ProfileState } from '../hooks/useProfile';
import { t } from '../i18n';
import { Icon } from './Icon';
import { StartCheck } from './IdCheck';
import { Modal } from './Modal';
import { ProfileForm } from './ProfileForm';
import { Button } from './ui';

// Right after the first login: who you are, then the ID check, which can wait.
export function Welcome({ step, state, onSaved, onDone, onSignOut }: { step: 'details' | 'id'; state: ProfileState; onSaved: () => void; onDone: () => void; onSignOut: () => void }) {
  if (step === 'details') {
    return (
      <Modal key="details" title="Set up your profile">
        <div className="mt-5">
          <ProfileForm state={state} submitLabel="Continue" onSaved={onSaved} />
        </div>
        <button type="button" onClick={onSignOut} className="mt-4 w-full text-center text-[13px] text-muted hover:text-fg">
          {t('Log out')}
        </button>
      </Modal>
    );
  }
  return (
    <Modal key="id" title="Verify your ID" onClose={onDone}>
      <IdStep onDone={onDone} />
    </Modal>
  );
}

function IdStep({ onDone }: { onDone: () => void }) {
  const check = useIdCheck();
  const passed = Object.values(check.id?.markets ?? {}).includes('APPROVED');
  return (
    <>
      <p className="mt-2 text-[14px] leading-relaxed text-muted">{t('You do this once. Gaian, who pays your family, needs it before you can send by QR code.')}</p>
      {passed ? (
        <p className="mt-5 flex items-center gap-2 text-[14px] font-medium text-positive">
          <Icon name="check" className="size-4" /> {t('Your ID is verified')}
        </p>
      ) : (
        <StartCheck check={check} className="mt-5" />
      )}
      <Button type="button" variant={passed ? 'primary' : 'ghost'} className="mt-3 w-full" onClick={onDone}>
        {passed ? t('Continue') : t('Skip for now')}
      </Button>
    </>
  );
}
