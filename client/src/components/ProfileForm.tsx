import { useMemo, useState, type FormEvent } from 'react';
import type { ProfileState } from '../hooks/useProfile';
import { getLang, t } from '../i18n';
import { COUNTRY_CODES, regionName } from '../lib/countries';
import { Button, Field, Input, Select } from './ui';

// Name, country and phone: on sign up and on the Profile page.
export function ProfileForm({ state, submitLabel, onSaved }: { state: ProfileState; submitLabel: string; onSaved?: () => void }) {
  const saved = state.account?.profile;
  const [name, setName] = useState(saved?.name ?? '');
  const [country, setCountry] = useState(saved?.country ?? '');
  const [phone, setPhone] = useState(saved?.phone ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lang = getLang();
  const countries = useMemo(() => COUNTRY_CODES.map((c) => [c, regionName(c)] as const).sort((a, b) => a[1].localeCompare(b[1], lang)), [lang]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return setError('Enter your name, letters only');
    if (!country) return setError('Pick your country');
    setBusy(true);
    setError(null);
    try {
      await state.save({ name, country, phone: phone || undefined });
      onSaved?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <Field label="Your name" htmlFor="pf-name" hint="Your family sees your first name on receipts.">
        <Input id="pf-name" autoComplete="name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Where you live" htmlFor="pf-country">
        <Select id="pf-country" autoComplete="country" value={country} onChange={(e) => setCountry(e.target.value)}>
          <option value="" disabled>
            {t('Pick your country')}
          </option>
          {countries.map(([code, label]) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </Select>
      </Field>
      {state.account?.phoneAllowed && (
        <Field label="Phone number (optional)" htmlFor="pf-phone" hint="Stored encrypted and never shown on receipts.">
          <Input id="pf-phone" type="tel" autoComplete="tel" maxLength={24} placeholder="+63 917 123 4567" value={phone} onChange={(e) => setPhone(e.target.value)} className="num" />
        </Field>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-negative">
          {t(error)}
        </p>
      )}
      <Button type="submit" variant="primary" className="w-full" loading={busy}>
        {t(submitLabel)}
      </Button>
    </form>
  );
}
