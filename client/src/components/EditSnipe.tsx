import { useState, type FormEvent } from 'react';
import { t as tx } from '../i18n';
import type { SnipeEdit } from '../lib/api';
import { describeRecipient, formatRate } from '../lib/format';
import type { Snipe } from '../lib/types';
import { Button, Field, Input } from './ui';

// datetime-local wants local time without a zone
function toLocalInput(iso?: string) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function EditSnipe({
  snipe: s,
  rate,
  onSave,
  onClose,
}: {
  snipe: Snipe;
  rate?: number;
  onSave: (patch: SnipeEdit) => Promise<void>;
  onClose: () => void;
}) {
  const [target, setTarget] = useState(String(s.targetRate));
  const [sendBy, setSendBy] = useState(toLocalInput(s.sendBy));
  const [floor, setFloor] = useState(s.floorRate ? String(s.floorRate) : '');
  const [address, setAddress] = useState(s.recipient.kind === 'stellar' ? s.recipient.address : '');
  const [bank, setBank] = useState(s.recipient.kind === 'bank' ? s.recipient : { bank: '', accountNumber: '', accountName: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const t = Number(target);
  const f = floor ? Number(floor) : undefined;
  const warn =
    rate !== undefined && t > 0 && rate >= t
      ? tx('The rate is already {rate}, so this sends on the next check.', { rate: formatRate(s.pair, rate) })
      : rate !== undefined && f !== undefined && f > 0 && rate <= f
        ? tx('The rate is already at or below this stop-loss, so it sends on the next check.')
        : null;

  const typed: Snipe['recipient'] =
    s.recipient.kind === 'stellar'
      ? { kind: 'stellar', address: address.trim() }
      : { kind: 'bank', bank: bank.bank.trim(), accountNumber: bank.accountNumber.trim(), accountName: bank.accountName.trim() };
  // who a QR code pays can't be retyped
  const newRecipient = s.kind !== 'alert' && !(s.recipient.kind === 'bank' && s.recipient.qr) && Object.entries(typed).some(([k, v]) => (s.recipient as unknown as Record<string, unknown>)[k] !== v);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!(t > 0)) return setError('Enter a target rate');
    if (f !== undefined && !(f > 0 && f < t)) return setError('The stop-loss has to be below the target');
    setSaving(true);
    setError(null);
    try {
      if (s.kind === 'alert') {
        await onSave({ targetRate: t });
        onClose();
        return;
      }
      await onSave({
        targetRate: t,
        sendBy: sendBy ? new Date(sendBy).toISOString() : null,
        floorRate: f ?? null,
        ...(newRecipient && { recipient: typed }),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the changes");
    } finally {
      setSaving(false);
    }
  };

  const id = (k: string) => `edit-${s.id}-${k}`;

  return (
    <form onSubmit={submit} className="view-in mt-4 rounded-xl border border-line bg-bg/60 p-4">
      <div className={s.kind === 'alert' ? 'max-w-xs' : 'grid gap-4 sm:grid-cols-3'}>
        <Field label={s.kind === 'alert' ? tx('Alert me when {pair} reaches', { pair: s.pair }) : tx('Send when {pair} reaches', { pair: s.pair })} htmlFor={id('target')}>
          <Input id={id('target')} inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} className="num" />
        </Field>
        {s.kind !== 'alert' && (
          <>
        <Field label="Send by" htmlFor={id('sendby')} hint="Optional">
          <Input id={id('sendby')} type="datetime-local" value={sendBy} onChange={(e) => setSendBy(e.target.value)} />
        </Field>
        <Field label="Stop-loss" htmlFor={id('floor')} hint="Optional">
          <Input id={id('floor')} inputMode="decimal" value={floor} onChange={(e) => setFloor(e.target.value)} className="num" placeholder={tx('None')} />
        </Field>
          </>
        )}
      </div>

      <div className={s.kind === 'alert' ? 'hidden' : 'mt-4'}>
        {s.recipient.kind === 'stellar' ? (
          <Field label="Recipient address" htmlFor={id('addr')}>
            <Input id={id('addr')} value={address} onChange={(e) => setAddress(e.target.value)} className="font-mono text-[13px]" spellCheck={false} />
          </Field>
        ) : s.recipient.qr ? (
          <p className="text-[13px] text-muted">
            {tx('Pays {name} with their QR code. To pay someone else, cancel and create a new snipe.', { name: `${s.recipient.accountName} · ${describeRecipient(s.recipient)}` })}
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Bank or wallet" htmlFor={id('bank')}>
              <Input id={id('bank')} value={bank.bank} onChange={(e) => setBank({ ...bank, bank: e.target.value })} />
            </Field>
            <Field label="Account number" htmlFor={id('acct')}>
              <Input id={id('acct')} value={bank.accountNumber} onChange={(e) => setBank({ ...bank, accountNumber: e.target.value })} />
            </Field>
            <Field label="Account holder" htmlFor={id('name')}>
              <Input id={id('name')} value={bank.accountName} onChange={(e) => setBank({ ...bank, accountName: e.target.value })} />
            </Field>
          </div>
        )}
      </div>

      {newRecipient && <p className="mt-3 text-[13px] text-muted">{tx('Changing who gets paid needs an approval from your wallet.')}</p>}
      {warn && <p className="mt-3 text-[13px] text-warn">{warn}</p>}
      {error && <p className="mt-3 text-[13px] text-negative">{tx(error)}</p>}
      <p className={s.kind === 'alert' ? 'hidden' : 'mt-3 text-[12px] text-faint'}>{tx("The amount can't change because it's already deposited. To send a different amount, cancel and create a new snipe.")}</p>

      <div className="mt-4 flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={onClose} disabled={saving}>
          {tx('Close')}
        </Button>
        <Button type="submit" size="sm" variant="primary" loading={saving}>
          {tx('Save changes')}
        </Button>
      </div>
    </form>
  );
}
