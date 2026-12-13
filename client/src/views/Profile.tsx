import { useState, type ReactNode } from 'react';
import { CopyButton } from '../components/CopyButton';
import { Icon } from '../components/Icon';
import { StartCheck } from '../components/IdCheck';
import { ProfileForm } from '../components/ProfileForm';
import { useToast } from '../components/Toast';
import { Button, Card, CardHeader, cx, Spinner } from '../components/ui';
import { useIdCheck } from '../hooks/useIdCheck';
import type { ProfileState } from '../hooks/useProfile';
import type { LoggedInWallet } from '../hooks/useWallet';
import { getLang, t } from '../i18n';
import type { IdStatus } from '../lib/api';
import { shortAddress } from '../lib/format';
import { countryName, PAIR_BY_ID } from '../lib/pairs';
import type { Pair } from '../lib/types';
import { walletErrorText } from '../lib/walletErrors';
import { PageTitle } from './Vault';

const ID_LABEL: Record<IdStatus, [string, string]> = {
  APPROVED: ['Verified', 'text-positive'],
  PENDING: ['Being checked', 'text-info'],
  NOT_STARTED: ['Not verified', 'text-muted'],
  REJECTED: ['Not accepted', 'text-negative'],
};

const day = (iso: string) =>
  new Date(iso).toLocaleString(getLang() === 'fil' ? 'fil-PH' : getLang(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export function Profile({ state, wallet, qrPayouts }: { state: ProfileState; wallet: LoggedInWallet; qrPayouts: boolean }) {
  const toast = useToast();
  return (
    <div className="space-y-6">
      <PageTitle title="Profile" />
      {!state.account ? (
        <Card className="flex items-center gap-3 px-5 py-6 text-[14px] text-muted">
          {state.error ? (
            <>
              <span className="text-negative">{t(state.error)}</span>
              <Button size="sm" onClick={() => void state.load()}>
                {t('Try again')}
              </Button>
            </>
          ) : (
            <Spinner />
          )}
        </Card>
      ) : (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader title="Your details" />
            <div className="px-5 py-5">
              <ProfileForm key={state.account.profile ? 'saved' : 'new'} state={state} submitLabel="Save" onSaved={() => toast({ tone: 'ok', title: 'Profile saved' })} />
            </div>
          </Card>
          <div className="space-y-6">
            {qrPayouts && <IdCard />}
            <PasskeyCard state={state} />
            <Card>
              <CardHeader title="Wallet" />
              <div className="space-y-4 px-5 py-4">
                {wallet.user?.email && <p className="truncate text-[14px]">{wallet.user.email}</p>}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="font-mono text-[13px] text-muted" title={wallet.address}>
                    {shortAddress(wallet.address, 6)}
                  </span>
                  <CopyButton value={wallet.address} />
                </div>
                <Button size="sm" onClick={() => void wallet.signOut()}>
                  {t('Log out')}
                </Button>
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

function IdCard() {
  const check = useIdCheck();
  const rows = Object.entries(check.id?.markets ?? {}) as Array<[Pair, IdStatus]>;
  return (
    <Card>
      <CardHeader title="ID check" description="You do it once. It's needed to send by QR code." />
      <div className="px-5 py-4">
        {rows.length > 0 ? (
          <ul className="space-y-2.5">
            {rows.map(([pair, status]) => (
              <li key={pair} className="flex items-center justify-between text-[14px]">
                <span>{countryName(PAIR_BY_ID[pair])}</span>
                <span className={cx('flex items-center gap-1.5 text-[13px] font-medium', ID_LABEL[status][1])}>
                  {status === 'APPROVED' && <Icon name="check" className="size-3.5" />}
                  {t(ID_LABEL[status][0])}
                </span>
              </li>
            ))}
          </ul>
        ) : check.problem ? (
          <p className="text-[13px] text-negative">
            {check.problem}{' '}
            <button type="button" className="font-medium text-accent hover:underline" onClick={() => void check.load()}>
              {t('Try again')}
            </button>
          </p>
        ) : (
          <Spinner />
        )}
        {rows.length > 0 && !check.done && <StartCheck check={check} className="mt-5" />}
      </div>
    </Card>
  );
}

const RESET_OPEN_MS = 48 * 3_600_000;

function PasskeyCard({ state }: { state: ProfileState }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const { passkey } = state.account!;
  const resetting = passkey.resetAt && Date.parse(passkey.resetAt) + RESET_OPEN_MS > Date.now() ? passkey.resetAt : null;
  const canReplaceLost = resetting !== null && Date.parse(resetting) <= Date.now();

  const run = async (name: string, fn: () => Promise<unknown>, done?: string) => {
    setBusy(name);
    try {
      await fn();
      if (done) toast({ tone: 'ok', title: done });
    } catch (err) {
      toast({ tone: 'error', title: 'Passkey not changed', body: walletErrorText(err) });
    } finally {
      setBusy(null);
    }
  };

  let body: ReactNode;
  if (passkey.builtIn) {
    body = <p className="text-[14px] leading-relaxed text-muted">{t('Your wallet is a passkey, so your device already confirms every deposit.')}</p>;
  } else if (!passkey.set) {
    body = (
      <Button variant="primary" loading={busy === 'add'} disabled={!!busy} onClick={() => void run('add', state.setUpPasskey, 'Passkey added')}>
        {t('Add passkey')}
      </Button>
    );
  } else {
    body = (
      <>
        <p className="flex items-center gap-2 text-[14px] font-medium text-positive">
          <Icon name="check" className="size-4" /> {t('Added {date}', { date: day(passkey.since!) })}
        </p>
        {resetting && !canReplaceLost && (
          <p className="mt-3 rounded-xl border border-warn/25 bg-warn/[0.07] px-3.5 py-2.5 text-[13px] leading-relaxed text-warn">
            {t("Someone asked to replace this passkey without it. That works from {date}. If it wasn't you, stop it now.", { date: day(resetting) })}
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button size="sm" loading={busy === 'add'} disabled={!!busy} onClick={() => void run('add', state.setUpPasskey, 'Passkey replaced')}>
            {t('Replace passkey')}
          </Button>
          {resetting ? (
            <Button size="sm" loading={busy === 'stop'} disabled={!!busy} onClick={() => void run('stop', state.stopReset)}>
              {t('Stop it')}
            </Button>
          ) : (
            <Button size="sm" variant="ghost" loading={busy === 'lost'} disabled={!!busy} onClick={() => void run('lost', state.askReset)}>
              {t('I lost this passkey')}
            </Button>
          )}
        </div>
        {!resetting && (
          <p className="mt-3 text-xs leading-relaxed text-faint">{t('Replacing it needs the old one. If you lost it, you can add a new one after 24 hours. Cancelling a snipe never needs it.')}</p>
        )}
      </>
    );
  }

  return (
    <Card>
      <CardHeader title="Passkey" description="Confirms every snipe you send." />
      <div className="px-5 py-4">{body}</div>
    </Card>
  );
}
