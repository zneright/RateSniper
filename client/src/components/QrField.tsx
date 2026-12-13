import { useRef, useState } from 'react';
import { t } from '../i18n';
import { checkQr } from '../lib/api';
import { maskAccount } from '../lib/format';
import { readQrImage, SAMPLE_QR } from '../lib/qr';
import { PAIR_BY_ID } from '../lib/pairs';
import type { Pair, QrPayee } from '../lib/types';
import { Icon } from './Icon';
import { Button, Field, Input, Spinner } from './ui';

// The family's payment QR code, as a picture or as text. Only a code the server has read and
// our payout partner can pay is handed back.
export function QrField({ pair, payee, error, onChange }: { pair: Pair; payee: QrPayee | null; error?: string; onChange: (qr: string, payee: QrPayee | null) => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  // the last code asked about, so a slow answer can't overwrite a newer one
  const asked = useRef('');

  const check = async (value: string) => {
    const qr = value.trim();
    asked.current = qr;
    setProblem(null);
    if (!qr) return setBusy(false);
    setBusy(true);
    try {
      const to = await checkQr(qr, pair);
      if (asked.current === qr) onChange(qr, to);
    } catch (err) {
      if (asked.current === qr) setProblem(err instanceof Error ? err.message : "That doesn't look like a payment QR code");
    } finally {
      if (asked.current === qr) setBusy(false);
    }
  };

  const pick = async (picked?: File) => {
    if (!picked) return;
    setText('');
    setProblem(null);
    setBusy(true);
    const found = await readQrImage(picked).catch(() => null);
    if (found) return check(found);
    setBusy(false);
    setProblem('No QR code found in that picture. Try a clearer one.');
  };

  if (payee) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-line-strong bg-raised/60 px-4 py-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-positive/12 text-positive">
          <Icon name="check" className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-medium">{payee.name}</p>
          <p className="num truncate text-[13px] text-muted">
            {payee.bank} {payee.account.includes('@') ? payee.account : maskAccount(payee.account)}
            {payee.city && ` · ${payee.city}`}
          </p>
        </div>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setText('');
            onChange('', null);
          }}
        >
          {t('Change')}
        </Button>
      </div>
    );
  }

  return (
    <Field
      label="Their payment QR code"
      htmlFor="qr"
      error={problem ?? error}
      hint={t('In {apps} or a bank app they open their own QR code for receiving money and send you the picture.', { apps: PAIR_BY_ID[pair].qrApps ?? '' })}
    >
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          id="qr"
          autoComplete="off"
          spellCheck={false}
          placeholder={t('Paste the text of the code')}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            void check(e.target.value);
          }}
          aria-invalid={Boolean(problem ?? error)}
          className="font-mono text-[13px]"
        />
        <Button type="button" className="h-11 shrink-0" disabled={busy} onClick={() => file.current?.click()}>
          {busy && <Spinner />}
          {t('Upload picture')}
        </Button>
      </div>
      <input
        ref={file}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <button type="button" className="text-[13px] font-medium text-accent hover:underline" onClick={() => void check(SAMPLE_QR[pair] ?? '')}>
        {t('No code at hand? Use a sample')}
      </button>
    </Field>
  );
}
