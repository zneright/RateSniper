import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { RateChart } from '../components/RateChart';
import { Button, Card, CardHeader, Field, Input, Segmented, Select } from '../components/ui';
import { useRateHistory } from '../hooks/useRateHistory';
import { PAIRS, PAIR_BY_ID } from '../lib/pairs';
import { STELLAR_ADDRESS_RE, formatAmount, formatPct, formatRate } from '../lib/format';
import type { HistoryRange, Pair, RateMap, Recipient, SnipeDraft } from '../lib/types';

const MAX_AMOUNT = 10_000;

type RecipientKind = Recipient['kind'];

interface FormState {
  pair: Pair;
  amount: string;
  target: string;
  kind: RecipientKind;
  address: string;
  bank: string;
  accountNumber: string;
  accountName: string;
  sendBy: string; // datetime-local, in the user's timezone
  floor: string;
}

type Errors = Partial<Record<keyof FormState, string>>;

function validate(f: FormState): Errors {
  const e: Errors = {};
  const amount = Number(f.amount);
  const target = Number(f.target);

  if (!f.amount) e.amount = 'Enter an amount';
  else if (!(amount > 0)) e.amount = 'Amount must be more than 0';
  else if (amount > MAX_AMOUNT) e.amount = `Max ${MAX_AMOUNT.toLocaleString()} USDC per snipe`;

  if (!f.target) e.target = 'Enter a target rate';
  else if (!(target > 0)) e.target = 'Rate must be more than 0';

  if (f.floor) {
    const floor = Number(f.floor);
    if (!(floor > 0)) e.floor = 'Rate must be more than 0';
    else if (target > 0 && floor >= target) e.floor = 'Has to be below your target';
  }

  if (f.sendBy) {
    const t = new Date(f.sendBy).getTime();
    if (!Number.isFinite(t)) e.sendBy = 'Pick a date and time';
    else if (t < Date.now() + 2 * 60_000) e.sendBy = 'At least a couple of minutes from now';
    else if (t > Date.now() + 90 * 86_400_000) e.sendBy = 'At most 90 days out';
  }

  if (f.kind === 'stellar') {
    if (!STELLAR_ADDRESS_RE.test(f.address.trim())) e.address = 'Should be a 56-character address starting with G';
  } else {
    if (f.accountNumber.trim().length < 4) e.accountNumber = 'Enter the account or mobile number';
    if (f.accountName.trim().length < 2) e.accountName = 'Enter the account holder name';
  }
  return e;
}

export function CreateSnipe({
  rates,
  signedIn,
  cantSign,
  onCreate,
}: {
  rates: RateMap;
  signedIn: boolean;
  // signed in, but this browser doesn't hold the wallet key
  cantSign?: boolean;
  onCreate: (draft: SnipeDraft) => Promise<unknown>;
}) {
  const [form, setForm] = useState<FormState>({
    pair: 'USD/PHP',
    amount: '100',
    target: '',
    kind: 'bank',
    address: '',
    bank: PAIR_BY_ID['USD/PHP'].banks[0],
    accountNumber: '',
    accountName: '',
    sendBy: '',
    floor: '',
  });
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const info = PAIR_BY_ID[form.pair];
  const current = rates[form.pair]?.value;
  const [range, setRange] = useState<HistoryRange>('24h');
  const history = useRateHistory(form.pair, range);
  const errors = useMemo(() => validate(form), [form]);
  const show = (k: keyof FormState) => (submitted ? errors[k] : undefined);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const changePair = (pair: Pair) =>
    setForm((f) => ({ ...f, pair, target: '', floor: '', bank: PAIR_BY_ID[pair].banks[0] }));

  const amount = Number(form.amount);
  const target = Number(form.target);
  const floor = Number(form.floor);
  const gap = target > 0 && current ? ((target - current) / current) * 100 : undefined;
  const xlmUsd = rates['XLM/USD']?.value;
  const depositXlm = signedIn && amount > 0 && xlmUsd ? amount / xlmUsd : undefined;
  const localPayout = info.base === 'USD' && amount > 0 && target > 0 ? amount * target : undefined;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (Object.keys(errors).length) return;

    const recipient: Recipient =
      form.kind === 'stellar'
        ? { kind: 'stellar', address: form.address.trim() }
        : {
            kind: 'bank',
            bank: form.bank,
            accountNumber: form.accountNumber.trim(),
            accountName: form.accountName.trim(),
          };

    setSaving(true);
    setSubmitError(null);
    try {
      await onCreate({
        pair: form.pair,
        amount,
        targetRate: target,
        recipient,
        sendBy: form.sendBy ? new Date(form.sendBy).toISOString() : undefined,
        floorRate: form.floor ? floor : undefined,
      });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Could not create the snipe');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <Card>
        <CardHeader title="New snipe" description="Set a rate. We watch it around the clock and send when it's hit." />

        <div className="space-y-6 px-5 py-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Pair" htmlFor="pair">
              <Select id="pair" value={form.pair} onChange={(e) => changePair(e.target.value as Pair)}>
                {PAIRS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.id}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Amount" htmlFor="amount" error={show('amount')} hint={signedIn ? 'USDC value. You deposit the XLM equivalent from your wallet.' : 'USDC value. Sign in to fund it from your own wallet.'}>
              <div className="relative">
                <Input
                  id="amount"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={form.amount}
                  onChange={(e) => set('amount', e.target.value)}
                  aria-invalid={!!show('amount')}
                  className="num pr-16"
                />
                <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-faint">
                  USDC
                </span>
              </div>
            </Field>
          </div>

          <Field
            label={`Target rate (${form.pair})`}
            htmlFor="target"
            error={show('target')}
            hint={
              current !== undefined && (
                <>
                  Now <span className="num text-muted">{formatRate(form.pair, current)}</span>
                  {gap !== undefined && (
                    <>
                      {' · '}
                      <span className="num">{formatPct(gap)}</span> from current
                    </>
                  )}
                </>
              )
            }
          >
            <div className="flex gap-2">
              <div className="relative flex-1">
                <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-faint">
                  ≥ {info.prefix}
                </span>
                <Input
                  id="target"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step={1 / 10 ** info.decimals}
                  placeholder={current ? formatRate(form.pair, current) : ''}
                  value={form.target}
                  onChange={(e) => set('target', e.target.value)}
                  aria-invalid={!!show('target')}
                  className="num pl-10"
                />
              </div>
              {current !== undefined &&
                [0.5, 1, 2].map((pct) => (
                  <Button
                    key={pct}
                    type="button"
                    size="md"
                    variant="ghost"
                    className="num hidden border border-line px-2.5 sm:inline-flex"
                    onClick={() => set('target', (current * (1 + pct / 100)).toFixed(info.decimals))}
                  >
                    +{pct}%
                  </Button>
                ))}
            </div>
          </Field>

          <div className="grid gap-5 sm:grid-cols-2">
            <Field
              label="Send by (optional)"
              htmlFor="sendBy"
              error={show('sendBy')}
              hint="If the target isn't hit by then, it sends at the market rate."
            >
              <Input
                id="sendBy"
                type="datetime-local"
                value={form.sendBy}
                onChange={(e) => set('sendBy', e.target.value)}
                aria-invalid={!!show('sendBy')}
                className="num [color-scheme:dark]"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {SEND_BY_PRESETS.map((p) => (
                  <Chip key={p.label} onClick={() => set('sendBy', toLocalInput(p.at()))}>
                    {p.label}
                  </Chip>
                ))}
                {form.sendBy && <Chip onClick={() => set('sendBy', '')}>Clear</Chip>}
              </div>
            </Field>

            <Field
              label="Stop-loss (optional)"
              htmlFor="floor"
              error={show('floor')}
              hint="Sends right away if the rate drops this low."
            >
              <div className="relative">
                <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-faint">
                  ≤ {info.prefix}
                </span>
                <Input
                  id="floor"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step={1 / 10 ** info.decimals}
                  value={form.floor}
                  onChange={(e) => set('floor', e.target.value)}
                  aria-invalid={!!show('floor')}
                  className="num pl-10"
                />
              </div>
              {current !== undefined && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {[1, 2, 3].map((pct) => (
                    <Chip key={pct} onClick={() => set('floor', (current * (1 - pct / 100)).toFixed(info.decimals))}>
                      −{pct}%
                    </Chip>
                  ))}
                  {form.floor && <Chip onClick={() => set('floor', '')}>Clear</Chip>}
                </div>
              )}
            </Field>
          </div>

          <div className="rounded-md border border-line bg-bg/40 px-3 pt-3 pb-2">
            <div className="mb-1 flex items-center justify-between gap-3">
              <p className="text-xs text-muted">
                {form.pair} · last {range === '24h' ? '24 hours' : '7 days'}
              </p>
              <Segmented<HistoryRange>
                value={range}
                onChange={setRange}
                options={[
                  { value: '24h', label: '24h' },
                  { value: '7d', label: '7d' },
                ]}
              />
            </div>
            <RateChart
              pair={form.pair}
              range={range}
              points={history.points}
              current={current}
              targets={[
                ...(target > 0 ? [{ value: target, active: true }] : []),
                ...(floor > 0 ? [{ value: floor, label: 'Stop-loss', floor: true }] : []),
              ]}
              loading={history.loading}
              error={history.error}
              height={170}
            />
          </div>

          <div className="space-y-4 border-t border-line pt-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-medium">Recipient</h3>
              <Segmented<RecipientKind>
                value={form.kind}
                onChange={(v) => set('kind', v)}
                options={[
                  { value: 'bank', label: 'Bank / QR' },
                  { value: 'stellar', label: 'Stellar address' },
                ]}
              />
            </div>

            {form.kind === 'stellar' ? (
              <Field label="Stellar address" htmlFor="address" error={show('address')}>
                <Input
                  id="address"
                  placeholder="G…"
                  spellCheck={false}
                  autoComplete="off"
                  value={form.address}
                  onChange={(e) => set('address', e.target.value.toUpperCase())}
                  aria-invalid={!!show('address')}
                  className="font-mono text-[13px]"
                />
              </Field>
            ) : (
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="Bank or wallet" htmlFor="bank">
                  <Select id="bank" value={form.bank} onChange={(e) => set('bank', e.target.value)}>
                    {info.banks.map((b) => (
                      <option key={b}>{b}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Account / mobile number" htmlFor="acct" error={show('accountNumber')}>
                  <Input
                    id="acct"
                    autoComplete="off"
                    value={form.accountNumber}
                    onChange={(e) => set('accountNumber', e.target.value)}
                    aria-invalid={!!show('accountNumber')}
                    className="num"
                  />
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Account holder" htmlFor="holder" error={show('accountName')}>
                    <Input
                      id="holder"
                      autoComplete="off"
                      value={form.accountName}
                      onChange={(e) => set('accountName', e.target.value)}
                      aria-invalid={!!show('accountName')}
                    />
                  </Field>
                </div>
              </div>
            )}
          </div>
        </div>
      </Card>

      <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
        <Card>
          <CardHeader title="Summary" />
          <dl className="space-y-3 px-5 py-4 text-sm">
            <Row label="Trigger">
              {form.pair} ≥ {target > 0 ? formatRate(form.pair, target) : '—'}
            </Row>
            <Row label="You send">{amount > 0 ? `${formatAmount(amount)} USDC` : '—'}</Row>
            {form.kind === 'bank' && localPayout !== undefined && (
              <Row label="They get ≈">
                {info.prefix}
                {formatAmount(localPayout)}
              </Row>
            )}
            {signedIn ? (
              <Row label="You deposit ≈">{depositXlm !== undefined ? `${formatAmount(depositXlm)} XLM` : '—'}</Row>
            ) : (
              <Row label="Deposit">
                <span className="font-normal text-muted">None, demo snipe</span>
              </Row>
            )}
            {form.sendBy && !errors.sendBy && (
              <Row label="Or send by">{new Date(form.sendBy).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</Row>
            )}
            {floor > 0 && !errors.floor && (
              <Row label="Stop-loss">
                ≤ {formatRate(form.pair, floor)}
              </Row>
            )}
            <Row label="Checked">Every minute</Row>
          </dl>
          {floor > 0 && current !== undefined && floor >= current && (
            <p className="mx-5 mb-4 rounded-md border border-warn/25 bg-warn/[0.06] px-3 py-2 text-xs text-warn">
              Stop-loss is at or above the current rate, so this will send on the next check.
            </p>
          )}
          {gap !== undefined && gap <= 0 && (
            <p className="mx-5 mb-4 rounded-md border border-warn/25 bg-warn/[0.06] px-3 py-2 text-xs text-warn">
              Target is at or below the current rate, so this will fire on the next check.
            </p>
          )}
          <div className="border-t border-line px-5 py-4">
            <Button type="submit" variant="primary" className="w-full" loading={saving} disabled={cantSign}>
              {signedIn ? 'Create and deposit' : 'Create demo snipe'}
            </Button>
            {cantSign && (
              <p className="mt-3 text-xs text-warn">This browser can't sign for your wallet yet. See the note on the Vault page.</p>
            )}
            {submitError && <p className="mt-3 text-xs text-negative">{submitError}</p>}
            <p className="mt-3 text-xs leading-relaxed text-faint">
              {signedIn
                ? 'Your wallet signs one payment into the vault. The snipe goes live once it lands, and cancelling sends it back.'
                : 'Runs on our server, so it still fires if you close this tab. One payout per snipe.'}
            </p>
          </div>
        </Card>
      </aside>
    </form>
  );
}

const HOUR = 3_600_000;
const SEND_BY_PRESETS = [
  { label: 'In 1 hour', at: () => new Date(Date.now() + HOUR) },
  { label: 'Tomorrow', at: () => new Date(Date.now() + 24 * HOUR) },
  { label: 'In a week', at: () => new Date(Date.now() + 7 * 24 * HOUR) },
];

// datetime-local wants local wall-clock time with no zone
function toLocalInput(d: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function Chip({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="num h-6 rounded border border-line px-2 text-[11px] text-muted transition-colors hover:border-line-strong hover:text-fg"
    >
      {children}
    </button>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-muted">{label}</dt>
      <dd className="num text-right font-medium">{children}</dd>
    </div>
  );
}
