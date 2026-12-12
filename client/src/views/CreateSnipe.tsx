import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { getLang, t } from '../i18n';
import { RateChart } from '../components/RateChart';
import { Icon } from '../components/Icon';
import { Button, Card, Field, Input, Segmented, Select, CardHeader } from '../components/ui';
import { PageTitle } from './Vault';
import { useRateHistory } from '../hooks/useRateHistory';
import { reachOf, reachSentence } from '../lib/reach';
import { PAIRS, PAIR_BY_ID } from '../lib/pairs';
import { STELLAR_ADDRESS_RE, formatAmount, formatPct, formatRate } from '../lib/format';
import type { HistoryRange, Pair, RateMap, Recipient, SnipeDraft } from '../lib/types';

const MAX_AMOUNT = 10_000;
// unfunded demo snipes pay out of a shared wallet, so the server keeps them small
const GUEST_MAX_AMOUNT = 5;
const GUEST_PLAN_MAX_TOTAL = 15;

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
  else if (amount > MAX_AMOUNT) e.amount = t('Max {n} USDC per snipe', { n: MAX_AMOUNT.toLocaleString() });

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
  const [form, setForm] = useState<FormState>(() => ({
    pair: 'USD/PHP',
    amount: '100',
    target: '',
    ...takeDraft(),
    kind: 'bank',
    address: '',
    bank: PAIR_BY_ID['USD/PHP'].banks[0],
    accountNumber: '',
    accountName: '',
    sendBy: '',
    floor: '',
  }));
  const [submitted, setSubmitted] = useState(false);
  // 'alert' only messages you when the rate gets there: no amount, recipient or deposit
  const [mode, setMode] = useState<'send' | 'plan' | 'alert'>('send');
  const [months, setMonths] = useState(3);
  const [windowDays, setWindowDays] = useState(10);
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const info = PAIR_BY_ID[form.pair];
  const current = rates[form.pair]?.value;
  const [range, setRange] = useState<HistoryRange>('24h');
  const history = useRateHistory(form.pair, range);
  const reach = useMemo(() => reachOf(history.points, Number(form.target)), [history.points, form.target]);
  const errors = useMemo(() => {
    const all = validate(form);
    if (mode === 'alert') return all.target ? { target: all.target } : {};
    // a plan's deadline comes from its watch window
    if (mode === 'plan') delete all.sendBy;
    const amt = Number(form.amount);
    if (!signedIn && !all.amount && amt > 0) {
      if (mode === 'plan' && amt * months > GUEST_PLAN_MAX_TOTAL) all.amount = t('Demo plans are capped at {n} USDC in total. Sign in to plan more.', { n: GUEST_PLAN_MAX_TOTAL });
      else if (amt > GUEST_MAX_AMOUNT) all.amount = t('Demo snipes are capped at {n} USDC. Sign in to send more from your own wallet.', { n: GUEST_MAX_AMOUNT });
    }
    return all;
  }, [form, mode, signedIn, months]);
  const show = (k: keyof FormState) => (submitted ? errors[k] : undefined);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  // Until someone types an amount, keep the prefilled one inside the demo limit for guests.
  const [prefill] = useState(form.amount);
  const [amountTouched, setAmountTouched] = useState(false);
  useEffect(() => {
    if (amountTouched) return;
    const cap = signedIn ? MAX_AMOUNT : mode === 'plan' ? Math.min(GUEST_MAX_AMOUNT, Math.floor(GUEST_PLAN_MAX_TOTAL / months)) : GUEST_MAX_AMOUNT;
    const amount = Number(prefill) > cap ? String(cap) : prefill;
    setForm((f) => (f.amount === amount ? f : { ...f, amount }));
  }, [amountTouched, prefill, signedIn, mode, months]);

  const changePair = (pair: Pair) =>
    setForm((f) => ({ ...f, pair, target: '', floor: '', bank: PAIR_BY_ID[pair].banks[0] }));

  const amount = Number(form.amount);
  const target = Number(form.target);
  const floor = Number(form.floor);
  const gap = target > 0 && current ? ((target - current) / current) * 100 : undefined;
  const xlmUsd = rates['XLM/USD']?.value;
  const total = mode === 'plan' ? amount * months : amount;
  const depositXlm = signedIn && total > 0 && xlmUsd ? total / xlmUsd : undefined;
  const localPayout = info.base === 'USD' && amount > 0 && target > 0 ? amount * target : undefined;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (Object.keys(errors).length) return;

    if (mode === 'alert') {
      setSaving(true);
      setSubmitError(null);
      try {
        await onCreate({ kind: 'alert', pair: form.pair, targetRate: target, amount: 0, recipient: { kind: 'stellar', address: '' } });
      } catch (err) {
        setSubmitError(err instanceof Error ? err.message : t('Could not set the alert'));
      } finally {
        setSaving(false);
      }
      return;
    }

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
        sendBy: mode === 'send' && form.sendBy ? new Date(form.sendBy).toISOString() : undefined,
        floorRate: form.floor ? floor : undefined,
        ...(mode === 'plan' ? { kind: 'plan' as const, months, windowDays } : {}),
      });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : t('Could not create the snipe'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageTitle
        title={mode === 'alert' ? 'New rate alert' : mode === 'plan' ? 'New monthly plan' : 'New snipe'}
        action={
          <Segmented<'send' | 'plan' | 'alert'>
            value={mode}
            onChange={setMode}
            options={[
              { value: 'send', label: 'Send once' },
              { value: 'plan', label: 'Monthly' },
              { value: 'alert', label: 'Just alert me' },
            ]}
          />
        }
      />
    <form onSubmit={submit} noValidate className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <Card>

        <div className="space-y-6 px-5 py-5">
          {/* the send / receive ticket */}
          <div className="rounded-2xl border border-line-strong bg-raised/60 p-1.5">
            {mode !== 'alert' && (
            <div className="rounded-xl bg-surface px-4 py-3.5 shadow-[0_1px_2px_rgba(12,35,64,0.06)]">
              <label htmlFor="amount" className="text-[13px] font-medium text-muted">
                {mode === 'plan' ? t('You send each month') : t('You send')}
              </label>
              <div className="mt-1 flex items-center gap-3">
                <input
                  id="amount"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  placeholder="0.00"
                  value={form.amount}
                  onChange={(e) => {
                    setAmountTouched(true);
                    set('amount', e.target.value);
                  }}
                  aria-invalid={!!show('amount')}
                  className="num w-full min-w-0 bg-transparent text-[30px] font-semibold tracking-tight text-fg outline-none placeholder:text-line-strong"
                />
                <span className="flex shrink-0 items-center gap-2 rounded-full bg-raised py-1.5 pr-3.5 pl-1.5 text-[14px] font-semibold">
                  <span className="flex size-6 items-center justify-center rounded-full bg-accent text-[10px] text-white">$</span>
                  USDC
                </span>
              </div>
              {show('amount') ? (
                <p className="mt-1 text-xs text-negative">{t(show('amount')!)}</p>
              ) : (
                <p className="mt-1 text-xs text-faint">
                  {signedIn ? t('You deposit the XLM equivalent from your wallet.') : t('Demo snipes go up to {n} USDC. Sign in to fund bigger ones from your own wallet.', { n: GUEST_MAX_AMOUNT })}
                </p>
              )}
            </div>
            )}

            <div className="px-4 py-3.5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-line-strong bg-surface text-muted">
                  <Icon name="swap" className="size-3.5" />
                </span>
                <label htmlFor="target" className="text-[13px] text-muted">
                  {mode === 'alert' ? t('Alert me when {pair} reaches', { pair: form.pair }) : t('Send when {pair} reaches', { pair: form.pair })}
                </label>
                <div className="relative w-36">
                  <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-[13px] text-faint">
                    ≥ {info.prefix}
                  </span>
                  <input
                    id="target"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step={1 / 10 ** info.decimals}
                    placeholder={current ? formatRate(form.pair, current) : ''}
                    value={form.target}
                    onChange={(e) => set('target', e.target.value)}
                    aria-invalid={!!show('target')}
                    className="num h-9 w-full rounded-lg border border-line-strong bg-surface pr-2 pl-9 text-[14px] font-semibold outline-none focus:border-accent focus:ring-3 focus:ring-accent/15 aria-[invalid=true]:border-negative/60"
                  />
                </div>
                {current !== undefined && (
                  <div className="flex gap-1.5">
                    {[0.5, 1, 2].map((pct) => (
                      <Chip key={pct} onClick={() => set('target', (current * (1 + pct / 100)).toFixed(info.decimals))}>
                        +{pct}%
                      </Chip>
                    ))}
                  </div>
                )}
              </div>
              <p className="num mt-2 text-xs text-muted sm:pl-10">
                {show('target') ? (
                  <span className="text-negative">{t(show('target')!)}</span>
                ) : current !== undefined ? (
                  <>
                    {t('Now {rate}', { rate: formatRate(form.pair, current) })}
                    {gap !== undefined && <> · {t('{pct} from current', { pct: formatPct(gap) })}</>}
                  </>
                ) : (
                  t('Waiting for the oracle…')
                )}
              </p>
              {!show('target') && reach && (
                <p className="mt-1 text-xs text-muted sm:pl-10">
                  <span className={reach.hits > 0 ? 'text-fg' : undefined}>{reachSentence(form.pair, target, reach, range)}</span>{' '}
                  <span className="text-faint">{t('Past prices only, not a forecast.')}</span>
                </p>
              )}
            </div>

            <div className="rounded-xl bg-surface px-4 py-3.5 shadow-[0_1px_2px_rgba(12,35,64,0.06)]">
              <label htmlFor="pair" className="text-[13px] font-medium text-muted">
                {mode === 'alert' ? t('Rate now') : form.kind === 'bank' && info.base === 'USD' ? t('They receive at least') : t('Pair')}
              </label>
              <div className="mt-1 flex items-center gap-3">
                <p className="num min-w-0 flex-1 truncate text-[30px] font-semibold tracking-tight">
                  {mode !== 'alert' && localPayout !== undefined ? (
                    <>
                      <span className="text-faint">{info.prefix}</span>
                      {formatAmount(localPayout)}
                    </>
                  ) : mode === 'alert' && current !== undefined ? (
                    <>
                      <span className="text-faint">{info.prefix}</span>
                      {formatRate(form.pair, current)}
                    </>
                  ) : (
                    <span className="text-line-strong">—</span>
                  )}
                </p>
                <div className="relative shrink-0">
                  <select
                    id="pair"
                    value={form.pair}
                    onChange={(e) => changePair(e.target.value as Pair)}
                    className="h-9 appearance-none rounded-full bg-raised pr-8 pl-3.5 text-[14px] font-semibold outline-none focus:ring-3 focus:ring-accent/15"
                  >
                    {PAIRS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.id}
                      </option>
                    ))}
                  </select>
                  <svg aria-hidden viewBox="0 0 16 16" className="pointer-events-none absolute top-1/2 right-3 size-3 -translate-y-1/2 text-muted">
                    <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                  </svg>
                </div>
              </div>
              <p className="mt-1 text-xs text-faint">{info.name}</p>
            </div>
          </div>

          {mode !== 'alert' && (
          <div className="grid gap-5 sm:grid-cols-2">
            {mode === 'plan' ? (
              <Field
                label="Schedule"
                htmlFor="months"
                hint={t('Each month watches for {n} days, then sends at the market rate.', { n: windowDays })}
              >
                <div className="grid grid-cols-2 gap-2">
                  <Select id="months" value={months} onChange={(e) => setMonths(Number(e.target.value))} aria-label="Months">
                    {Array.from({ length: 11 }, (_, i) => i + 2).map((n) => (
                      <option key={n} value={n}>
                        {t('{n} months', { n })}
                      </option>
                    ))}
                  </Select>
                  <Select value={windowDays} onChange={(e) => setWindowDays(Number(e.target.value))} aria-label={t('Days to watch each month')}>
                    {[3, 5, 7, 10, 14, 21, 28].map((n) => (
                      <option key={n} value={n}>
                        {t('Watch {n} days', { n })}
                      </option>
                    ))}
                  </Select>
                </div>
              </Field>
            ) : (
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
                className="num"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {SEND_BY_PRESETS.map((p) => (
                  <Chip key={p.label} onClick={() => set('sendBy', toLocalInput(p.at()))}>
                    {t(p.label)}
                  </Chip>
                ))}
                {form.sendBy && <Chip onClick={() => set('sendBy', '')}>{t('Clear')}</Chip>}
              </div>
            </Field>
            )}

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
                  {form.floor && <Chip onClick={() => set('floor', '')}>{t('Clear')}</Chip>}
                </div>
              )}
            </Field>
          </div>
          )}

          <div className="rounded-xl border border-line px-3 pt-3 pb-2">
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
                ...(floor > 0 ? [{ value: floor, label: t('Stop-loss'), floor: true }] : []),
              ]}
              loading={history.loading}
              error={history.error}
              height={170}
            />
          </div>

          {mode !== 'alert' && (
          <div className="space-y-4 border-t border-line pt-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-[15px] font-semibold tracking-tight">{t('Recipient')}</h3>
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
          )}
        </div>
      </Card>

      <aside className="space-y-4 lg:sticky lg:top-10 lg:self-start">
        <Card>
          <CardHeader title="Summary" />
          <dl className="space-y-3 px-5 py-4 text-sm">
            <Row label="Trigger">
              {form.pair} ≥ {target > 0 ? formatRate(form.pair, target) : '—'}
            </Row>
            {mode === 'alert' && (
              <Row label="Sends">
                <span className="font-normal text-muted">{t('Nothing, just a message')}</span>
              </Row>
            )}
            {mode !== 'alert' && <Row label={mode === 'plan' ? 'Each month' : 'You send'}>{amount > 0 ? `${formatAmount(amount)} USDC` : '—'}</Row>}
            {mode === 'plan' && (
              <>
                <Row label="Schedule">
                  {t('{n} months', { n: months })} · {t('watch {n} days', { n: windowDays })}
                </Row>
                <Row label="Total">{amount > 0 ? `${formatAmount(total)} USDC` : '—'}</Row>
              </>
            )}
            {mode !== 'alert' && form.kind === 'bank' && localPayout !== undefined && (
              <Row label="They get ≈">
                {info.prefix}
                {formatAmount(localPayout)}
              </Row>
            )}
            {mode === 'alert' ? null : signedIn ? (
              <Row label="You deposit ≈">{depositXlm !== undefined ? `${formatAmount(depositXlm)} XLM` : '—'}</Row>
            ) : (
              <Row label="Deposit|noun">
                <span className="font-normal text-muted">{t('None, demo snipe')}</span>
              </Row>
            )}
            {mode === 'send' && form.sendBy && !errors.sendBy && (
              <Row label="Or send by">{new Date(form.sendBy).toLocaleString(getLang() === 'fil' ? 'fil-PH' : getLang(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</Row>
            )}
            {mode !== 'alert' && floor > 0 && !errors.floor && (
              <Row label="Stop-loss">
                ≤ {formatRate(form.pair, floor)}
              </Row>
            )}
            <Row label="Checked">{t('Every minute')}</Row>
          </dl>
          {mode !== 'alert' && floor > 0 && current !== undefined && floor >= current && (
            <p className="mx-5 mb-4 rounded-lg border border-warn/25 bg-warn/[0.07] px-3 py-2 text-xs text-warn">
              {t('Stop-loss is at or above the current rate, so this will send on the next check.')}
            </p>
          )}
          {gap !== undefined && gap <= 0 && (
            <p className="mx-5 mb-4 rounded-lg border border-warn/25 bg-warn/[0.07] px-3 py-2 text-xs text-warn">
              {mode === 'alert'
                ? t('The rate is already at this target, so the alert goes off on the next check.')
                : t('Target is at or below the current rate, so this will fire on the next check.')}
            </p>
          )}
          <div className="border-t border-line px-5 py-4">
            <Button type="submit" variant="primary" className="w-full" loading={saving} disabled={cantSign || (mode === 'alert' && !signedIn)}>
              {t(mode === 'alert' ? 'Set alert' : mode === 'plan' ? (signedIn ? 'Create plan and deposit' : 'Create demo plan') : signedIn ? 'Create and deposit' : 'Create demo snipe')}
            </Button>
            {mode === 'alert' && !signedIn && (
              <p className="mt-3 text-xs text-warn">{t('Sign in first. Alerts belong to your wallet so they can reach your Telegram.')}</p>
            )}
            {cantSign && (
              <p className="mt-3 text-xs text-warn">{t("This browser can't sign for your wallet yet. See the note on the Home page.")}</p>
            )}
            {submitError && <p className="mt-3 text-xs text-negative">{t(submitError)}</p>}
            <p className="mt-3 text-xs leading-relaxed text-faint">
              {mode === 'alert'
                ? t('Checked against the oracle every minute. You get a Telegram message (connect it on Home) and a notice here. No deposit, nothing sent.')
                : mode === 'plan'
                ? t("One deposit covers all {n} months. Month 1 starts as soon as it lands, then one a month. Cancelling refunds the months that haven't started.", { n: months })
                : signedIn
                ? t('Your wallet signs one payment into the vault. The snipe goes live once it lands, and cancelling sends it back.')
                : t('Runs on our server, so it still fires if you close this tab. One payout per snipe.')}
            </p>
          </div>
        </Card>
      </aside>
    </form>
    </div>
  );
}

// the landing page's converter hands over the numbers someone was just playing with
function takeDraft(): { amount?: string; target?: string } {
  try {
    const raw = sessionStorage.getItem('rs:draft');
    if (!raw) return {};
    sessionStorage.removeItem('rs:draft');
    const d = JSON.parse(raw) as { amount?: unknown; target?: unknown };
    return {
      ...(typeof d.amount === 'string' && d.amount ? { amount: d.amount } : {}),
      ...(typeof d.target === 'string' && d.target ? { target: d.target } : {}),
    };
  } catch {
    return {};
  }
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
      className="num h-7 rounded-full border border-line-strong bg-surface px-2.5 text-[12px] font-medium text-muted transition-colors hover:border-accent/40 hover:text-accent"
    >
      {children}
    </button>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-muted">{t(label)}</dt>
      <dd className="num text-right font-medium">{children}</dd>
    </div>
  );
}
