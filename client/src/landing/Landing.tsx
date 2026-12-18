import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Icon, type IconName } from '../components/Icon';
import { Logo, LogoMark } from '../components/Logo';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { ThemeToggle } from '../components/ThemeToggle';
import { t, tn } from '../i18n';
import { useRateHistory } from '../hooks/useRateHistory';
import { useRates } from '../hooks/useRates';
import { useTheme } from '../hooks/useTheme';
import { formatAmount, formatRate } from '../lib/format';
import { countryName, defaultPair, PAIR_BY_ID, PAIRS } from '../lib/pairs';
import type { Pair, PricePoint, RateMap } from '../lib/types';
import { StaticRibbon } from './StaticRibbon';

const PriceRibbon3D = lazy(() => import('./PriceRibbon3D'));
const HeroCoin3D = lazy(() => import('./HeroCoin3D'));
const Story3D = lazy(() => import('./Story3D'));
const Mark3D = lazy(() => import('./Mark3D'));

const REPO = 'https://github.com/zneright/RateSniper';
const SAMPLE_USD = 500;

function canUse3D() {
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setReduced(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return reduced;
}

// The card leans a few degrees towards the mouse. Touch screens skip it.
function useTilt<T extends HTMLElement>(off: boolean) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || off || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    const move = (e: PointerEvent) => {
      const b = el.getBoundingClientRect();
      const x = (e.clientX - b.left) / b.width - 0.5;
      const y = (e.clientY - b.top) / b.height - 0.5;
      el.style.transform = `perspective(1100px) rotateX(${(-y * 5).toFixed(2)}deg) rotateY(${(x * 6).toFixed(2)}deg)`;
    };
    const rest = () => (el.style.transform = '');
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerleave', rest);
    return () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerleave', rest);
    };
  }, [off]);
  return ref;
}

function range24h(points: PricePoint[]) {
  if (points.length < 2) return null;
  const vs = points.map((p) => p.v);
  return { lo: Math.min(...vs), hi: Math.max(...vs) };
}

export default function Landing({ loggedIn, onLogin, onSnipe }: { loggedIn: boolean; onLogin: () => void; onSnipe: () => void }) {
  const { rates, status } = useRates();
  // what the visitor picked in the converter; the whole page follows it
  const [picked, setPicked] = useState<Pair | null>(null);
  const pair = picked ?? defaultPair();
  const { points } = useRateHistory(pair, '24h');
  const now = rates[pair]?.value;
  const live = status === 'live' || status === 'stale';
  const reduced = useReducedMotion();
  const webgl = useMemo(canUse3D, []);

  useReveal();
  useEffect(() => {
    document.title = t('RateSniper: send money home when the rate is right');
  });

  return (
    <div className="min-h-screen bg-bg text-fg">
      <Nav loggedIn={loggedIn} onLogin={onLogin} />
      <Hero pair={pair} onPair={setPicked} now={now} webgl={webgl} still={reduced} live={live} points={points} loggedIn={loggedIn} onLogin={onLogin} onSnipe={onSnipe} />
      <Market rates={rates} points={points} pair={pair} now={now} webgl={webgl} still={reduced} />
      <HowItWorks pair={pair} now={now} animate={webgl && !reduced} />
      <Features />
      <Safety />
      <Closing loggedIn={loggedIn} onLogin={onLogin} webgl={webgl} still={reduced} />
      <Footer />
    </div>
  );
}

function Container({ children, className = '', reveal }: { children: ReactNode; className?: string; reveal?: boolean }) {
  return (
    <div data-reveal={reveal || undefined} className={`mx-auto w-full max-w-6xl px-5 sm:px-8 ${className}`}>
      {children}
    </div>
  );
}

function useReveal() {
  useEffect(() => {
    const els = document.querySelectorAll<HTMLElement>('[data-reveal]');
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.classList.add('is-in');
          io.unobserve(e.target);
        }
      },
      { rootMargin: '0px 0px -10% 0px' },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
}

function scrollTo(e: React.MouseEvent<HTMLAnchorElement>) {
  const id = e.currentTarget.getAttribute('href');
  if (!id?.startsWith('#') || id.startsWith('#/')) return;
  e.preventDefault();
  document.querySelector(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function Nav({ loggedIn, onLogin }: { loggedIn: boolean; onLogin: () => void }) {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-bg/85 backdrop-blur">
      <Container className="flex h-16 items-center gap-4 sm:gap-8">
        <a href="#top" onClick={(e) => { e.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }); }} aria-label="RateSniper">
          <Logo size="lg" className="max-[350px]:[&>span]:hidden" />
        </a>
        <nav className="hidden items-center gap-7 text-[14px] text-muted md:flex">
          <a href="#how" onClick={scrollTo} className="hover:text-fg">
            {t('How it works')}
          </a>
          <a href="#safety" onClick={scrollTo} className="hover:text-fg">
            {t('Safety')}
          </a>
          <a href={REPO} target="_blank" rel="noreferrer" className="hover:text-fg">
            GitHub
          </a>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <div className="hidden sm:block">
            <LanguageSwitcher />
          </div>
          <ThemeToggle />
          <button onClick={onLogin} className="h-10 shrink-0 rounded-full bg-accent px-4 text-[14px] font-semibold whitespace-nowrap text-white hover:brightness-110 press sm:px-5">
            {t(loggedIn ? 'Your wallet' : 'Log in')}
          </button>
        </div>
      </Container>
    </header>
  );
}

function Hero({
  pair,
  onPair,
  now,
  webgl,
  still,
  live,
  points,
  loggedIn,
  onLogin,
  onSnipe,
}: {
  pair: Pair;
  onPair: (p: Pair) => void;
  now?: number;
  webgl: boolean;
  still: boolean;
  live: boolean;
  points: PricePoint[];
  loggedIn: boolean;
  onLogin: () => void;
  onSnipe: () => void;
}) {
  return (
    <section className="relative overflow-hidden">
      <div aria-hidden className="hero-backdrop pointer-events-none absolute inset-0 -z-10" />
      <Container className="grid items-center gap-12 pt-14 pb-20 lg:grid-cols-[1.15fr_1fr] lg:gap-16 lg:pt-20 lg:pb-28">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-2 text-[14px] text-muted">
            <span className={`size-2 rounded-full ${live ? 'bg-positive' : 'bg-faint'}`} />
            {pair} <span className="num font-semibold text-fg">{now ? formatRate(pair, now) : '—'}</span>
            <span className="text-faint">· {t('live from Reflector')}</span>
          </p>
          <h1 className="mt-6 text-[44px] leading-[1.02] font-bold tracking-[-0.035em] sm:text-[60px] lg:text-[68px]">
            {t('Send money home when the rate is right.')}
          </h1>
          <p className="mt-6 max-w-lg text-[18px] leading-relaxed text-muted">
            {t('Pick the exchange rate you want. RateSniper checks it every minute and sends your money the moment the market gets there.')}
          </p>
          <div className="mt-9 flex flex-wrap gap-3">
            <button onClick={onLogin} className="h-12 rounded-full bg-accent px-7 text-[15px] font-semibold text-white hover:brightness-110 press">
              {t(loggedIn ? 'Your wallet' : 'Log in')}
            </button>
            <a
              href="#how"
              onClick={scrollTo}
              className="flex h-12 items-center rounded-full border border-line-strong px-7 text-[15px] font-semibold hover:bg-surface press"
            >
              {t('How it works')}
            </a>
          </div>
          <p className="mt-8 text-[13px] text-faint">{t('Stellar testnet · no seed phrase · cancel any time for a full refund')}</p>
          <div className="mt-10 border-t border-line pt-5">
            <p className="text-[12px] text-faint">{t('Runs on')}</p>
            <ul className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-[15px] font-semibold tracking-tight text-muted">
              {['Stellar', 'Reflector', 'Fystack', 'Gaian', 'Cavos'].map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </div>
          <div className="mt-3 -ml-2 sm:hidden">
            <LanguageSwitcher />
          </div>
        </div>

        <div className="relative mt-28 lg:mt-28">
          {webgl && (
            <div aria-hidden className="pointer-events-none absolute -top-40 right-0 size-52 sm:-top-52 sm:size-64 lg:-right-10">
              <Suspense>
                <HeroCoin3D still={still} />
              </Suspense>
            </div>
          )}
          <Converter pair={pair} onPair={onPair} rate={now} points={points} onSnipe={onSnipe} still={still} loggedIn={loggedIn} />
          <PaidToast pair={pair} now={now} />
        </div>
      </Container>
    </section>
  );
}

// The same send / receive maths the app uses, so people can feel the idea before signing in.
function Converter({ pair, onPair, rate, points, onSnipe, still, loggedIn }: { pair: Pair; onPair: (p: Pair) => void; rate?: number; points: PricePoint[]; onSnipe: () => void; still: boolean; loggedIn: boolean }) {
  const card = useTilt<HTMLDivElement>(still);
  const r = range24h(points);
  const { prefix, decimals } = PAIR_BY_ID[pair];
  const suggested = rate ? Math.max(r?.hi ?? 0, rate * 1.003) : undefined;
  const [amount, setAmount] = useState(String(SAMPLE_USD));
  const [target, setTarget] = useState('');
  const tgt = Number(target) || suggested;
  const a = Number(amount);
  const now = rate && a > 0 ? a * rate : undefined;
  const later = tgt && a > 0 ? a * tgt : undefined;
  const extra = now !== undefined && later !== undefined ? later - now : undefined;
  // a million Colombian pesos has to fit half a phone
  const show = (n: number) => `${prefix}${formatAmount(n, n >= 100_000 ? 0 : 2)}`;
  const big = show(later ?? now ?? 0).length > 10 ? 'text-[15px] sm:text-[20px]' : 'text-[20px] max-[350px]:text-[15px]';

  const go = () => {
    sessionStorage.setItem('rs:draft', JSON.stringify({ pair, amount, target: tgt ? tgt.toFixed(decimals) : '' }));
    onSnipe();
  };

  return (
    <div ref={card} className="tilt relative rounded-3xl border border-line bg-surface p-6 shadow-[0_24px_60px_-30px_rgba(12,35,64,0.35)] sm:p-7">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor="lp-amount" className="text-[13px] text-muted">
          {t('You send')}
        </label>
        <div className="relative min-w-0 text-muted">
          <select
            value={pair}
            onChange={(e) => {
              setTarget('');
              onPair(e.target.value as Pair);
            }}
            aria-label={t('Where is your family?')}
            className="h-9 w-full appearance-none truncate rounded-full bg-raised pr-8 pl-3.5 text-[14px] font-semibold text-fg outline-none focus:ring-3 focus:ring-accent/15"
          >
            {PAIRS.filter((p) => p.country).map((p) => (
              <option key={p.id} value={p.id}>
                {countryName(p)}
              </option>
            ))}
          </select>
          <svg aria-hidden viewBox="0 0 16 16" className="pointer-events-none absolute top-1/2 right-3 size-3 -translate-y-1/2">
            <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </div>
      </div>
      <div className="mt-1 flex items-center gap-3 border-b border-line pb-4">
        <input
          id="lp-amount"
          type="number"
          inputMode="decimal"
          min="0"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="num w-full min-w-0 bg-transparent text-[34px] font-bold tracking-tight outline-none"
        />
        <span className="shrink-0 text-[15px] font-semibold text-muted">USD</span>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line">
        <div className="bg-surface p-4">
          <p className="text-[12px] text-muted">{t('Send now at')}</p>
          <p className="num mt-1 text-[15px] font-semibold">{rate ? formatRate(pair, rate) : '—'}</p>
          <p className={`num mt-3 truncate font-bold tracking-tight ${big}`}>{now !== undefined ? show(now) : '—'}</p>
        </div>
        <div className="bg-surface p-4">
          <label htmlFor="lp-target" className="block text-[12px] text-muted">
            {t('Snipe at')}
          </label>
          <input
            id="lp-target"
            type="number"
            inputMode="decimal"
            min="0"
            step={1 / 10 ** decimals}
            placeholder={suggested ? suggested.toFixed(decimals) : ''}
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            className="num mt-1 block w-full bg-transparent text-[15px] font-semibold text-accent outline-none placeholder:text-accent"
          />
          <p className={`num mt-3 truncate font-bold tracking-tight ${big}`}>{later !== undefined ? show(later) : '—'}</p>
        </div>
      </div>

      <p className="num mt-4 text-[14px] text-muted">
        {extra === undefined ? (
          t('Waiting for the oracle…')
        ) : extra > 0 ? (
          <>
            {tn('Your family gets {amount} more if the rate gets there.', {
              amount: (
                <span key="a" className="font-semibold text-positive">
                  {prefix}
                  {formatAmount(extra)}
                </span>
              ),
            }) as ReactNode[]}
          </>
        ) : (
          t('That target is below today’s rate, so it would send right away.')
        )}
      </p>

      <button onClick={go} className="mt-5 h-12 w-full rounded-full bg-fg text-[15px] font-semibold text-bg hover:opacity-90 press">
        {t('Set this snipe')}
      </button>
      {!loggedIn && <p className="mt-3 text-center text-[12px] text-faint">{t('Log in to set it. Funding is free on testnet.')}</p>}
    </div>
  );
}

function Market({ rates, points, pair, now, webgl, still }: { rates: RateMap; points: PricePoint[]; pair: Pair; now?: number; webgl: boolean; still: boolean }) {
  const [theme] = useTheme();
  const r = range24h(points);
  const target = r ? r.hi * 1.0015 : undefined;
  const swing = r ? (r.hi - r.lo) * SAMPLE_USD : undefined;

  return (
    <section className="border-y border-line bg-surface">
      <Container className="grid lg:grid-cols-[1fr_300px]" reveal>
        <div className="min-w-0 py-10 lg:pr-10">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[13px] text-muted">{pair} · {t('last 24 hours')}</p>
              <p className="num mt-1 text-[32px] font-bold tracking-tight">{now ? formatRate(pair, now) : '—'}</p>
            </div>
            {target && (
              <p className="num text-[13px] text-muted">
                {tn('Dashed line: a snipe at {rate}', {
                  rate: (
                    <span key="r" className="font-semibold text-accent">
                      {formatRate(pair, target)}
                    </span>
                  ),
                }) as ReactNode[]}
              </p>
            )}
          </div>
          <div className="relative mt-4 aspect-[16/10] w-full sm:aspect-[16/8]">
            {webgl ? (
              <Suspense fallback={<StaticRibbon points={points} target={target} />}>
                <PriceRibbon3D key={`${theme}${pair}`} points={points} target={target} still={still} dark={theme === 'dark'} />
              </Suspense>
            ) : (
              <StaticRibbon points={points} target={target} />
            )}
          </div>
        </div>

        <aside className="border-t border-line py-10 lg:border-t-0 lg:border-l lg:pl-10">
          <p className="text-[22px] leading-snug font-bold tracking-tight">
            {r && swing !== undefined ? (
              <>
                {tn('Today’s swing is worth {amount} on a ${usd} transfer.', {
                  amount: (
                    <span key="a" className="text-accent">
                      {PAIR_BY_ID[pair].prefix}
                      {formatAmount(swing)}
                    </span>
                  ),
                  usd: SAMPLE_USD,
                }) as ReactNode[]}
              </>
            ) : (
              t('Loading today’s prices…')
            )}
          </p>
          <p className="mt-3 text-[14px] leading-relaxed text-muted">{t('Same money, same day. The only difference is when you pressed send.')}</p>

          {r && (
            <dl className="num mt-8 space-y-3 text-[14px]">
              <Row label={t('24h low')}>{formatRate(pair, r.lo)}</Row>
              <Row label={t('24h high')}>{formatRate(pair, r.hi)}</Row>
            </dl>
          )}

          <dl className="num mt-8 space-y-3 border-t border-line pt-6 text-[14px]">
            {PAIRS.map((p) => (
              <Row key={p.id} label={p.id}>
                {formatRate(p.id, rates[p.id]?.value)}
              </Row>
            ))}
          </dl>
          <p className="mt-3 text-[12px] text-faint">{t('Reflector oracle on Stellar, updated every 5 minutes.')}</p>
        </aside>
      </Container>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between">
      <dt className="text-muted">{label}</dt>
      <dd className="font-semibold">{children}</dd>
    </div>
  );
}

function HowItWorks({ pair, now, animate }: { pair: Pair; now?: number; animate: boolean }) {
  const [theme] = useTheme();
  const steps = useRef<HTMLOListElement>(null);
  const { prefix, banks } = PAIR_BY_ID[pair];
  const target = now ? now * 1.004 : undefined;
  return (
    <section id="how" className="scroll-mt-16">
      <Container className="py-24">
        <div data-reveal className="max-w-2xl">
          <h2 className="text-[34px] leading-tight font-bold tracking-tight sm:text-[40px]">{t('How it works')}</h2>
          <p className="mt-3 text-[16px] leading-relaxed text-muted">{t('Three steps, and only the first one is yours.')}</p>
        </div>
        <div className={animate ? 'lg:grid lg:grid-cols-[1.35fr_1fr] lg:gap-12' : ''}>
          {animate && (
            <div className="sticky top-16 z-10 -mx-5 h-[36vh] bg-bg sm:-mx-8 lg:mx-0 lg:h-[calc(100vh-4rem)] lg:bg-transparent">
              <Suspense>
                <Story3D steps={steps} dark={theme === 'dark'} paid={t('Paid')} amount={target ? `${prefix}${formatAmount(SAMPLE_USD * target)}` : ''} />
              </Suspense>
            </div>
          )}
        <ol ref={steps} className={animate ? 'story-steps mt-6 lg:mt-0' : 'mt-12 grid gap-5 lg:grid-cols-3'}>
          <Step n={1} title={t('Set your target')} body={t('Choose the pair, the amount and the rate you want. Send it to a Stellar address, or to a wallet or bank account back home.')}>
            <div className="rounded-xl border border-line bg-bg p-4">
              <p className="text-[11px] text-faint">{t('You send')}</p>
              <p className="num text-[22px] font-bold tracking-tight">500 <span className="text-[13px] text-muted">USDC</span></p>
              <div className="mt-3 flex items-center justify-between rounded-lg bg-surface px-3 py-2">
                <span className="text-[12px] text-muted">{pair} ≥</span>
                <span className="num text-[14px] font-semibold text-accent">{target ? formatRate(pair, target) : '—'}</span>
              </div>
              <p className="mt-3 text-[12px] text-muted">{t('to {name}', { name: `Maria · ${banks[0]}` })}</p>
            </div>
          </Step>
          <Step n={2} title={t('We watch it, day and night')} body={t('A worker reads the Reflector oracle every minute. It only acts on a fresh price, never a cached one.')}>
            <ul className="num space-y-1.5 rounded-xl border border-line bg-bg p-4 text-[12px]">
              {[0.9962, 0.9971, 0.9984, 0.9993, 1.0006].map((k, i, all) => {
                const hit = i === all.length - 1;
                return (
                  <li key={k} className="flex items-center gap-2">
                    <span className={`size-1.5 rounded-full ${hit ? 'bg-positive' : 'bg-line-strong'}`} />
                    <span className="text-faint">{`14:0${i + 1}`}</span>
                    <span className={hit ? 'font-semibold text-positive' : 'text-muted'}>{target ? formatRate(pair, target * k) : '—'}</span>
                    {hit && <span className="ml-auto text-positive">{t('Target hit')}</span>}
                  </li>
                );
              })}
            </ul>
          </Step>
          <Step n={3} title={t('It sends itself')} body={t('When the rate gets there, the payout goes out through a Fystack wallet and settles on Stellar in a few seconds. You get a receipt, and a Telegram message if you want one.')}>
            <div className="rounded-xl border border-line bg-bg p-4">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-positive/12 px-2 py-0.5 text-[11px] font-semibold text-positive">
                <Icon name="check" className="size-3" /> {t('Paid')}
              </span>
              <p className="num mt-2 text-[22px] font-bold tracking-tight">{target ? `${prefix}${formatAmount(500 * target)}` : '—'}</p>
              <p className="mt-1 text-[12px] text-muted">{t('Settled on Stellar in 4 seconds')}</p>
              <p className="num mt-3 truncate font-mono text-[11px] text-faint">tx 8a6f3111e0c4…</p>
            </div>
          </Step>
        </ol>
        </div>
      </Container>
    </section>
  );
}

function Step({ n, title, body, children }: { n: number; title: string; body: string; children: ReactNode }) {
  return (
    <li className="flex flex-col rounded-2xl border border-line bg-surface p-5">
      <div className="flex-1">{children}</div>
      <p className="num mt-6 text-[13px] font-semibold text-accent">0{n}</p>
      <h3 className="mt-1 text-[19px] font-bold tracking-tight">{title}</h3>
      <p className="mt-2 text-[14px] leading-relaxed text-muted">{body}</p>
    </li>
  );
}

const FEATURES: [IconName, string, string][] = [
  ['calendar', 'Monthly plans', 'Fund a few months at once. Each month waits for a good rate, then sends on its own.'],
  ['bell', 'Rate alerts', 'Just want to know? Get a message when the rate hits, with no deposit at all.'],
  ['bolt', 'Telegram alerts', 'Payouts, refunds and alerts land on your phone the moment they happen.'],
  ['link', 'Receipts to share', 'Every payout gets a public receipt page, with the recipient details hidden.'],
  ['refresh', 'Change your mind', 'Edit the target, deadline or recipient while a snipe waits, or cancel for a refund.'],
  ['swap', 'Four languages', 'English, Español, Filipino and Türkçe, right down to the Telegram messages.'],
];

function Features() {
  return (
    <section className="border-t border-line">
      <Container className="py-24" reveal>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="max-w-xl text-[34px] leading-tight font-bold tracking-tight sm:text-[40px]">{t('Built for people who send every month')}</h2>
          <p className="max-w-sm text-[15px] leading-relaxed text-muted">{t('Everything here works today on Stellar testnet.')}</p>
        </div>
        <div className="mt-12 grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(([icon, title, body]) => (
            <div key={title} className="bg-surface p-6 transition-colors hover:bg-raised/60">
              <span className="grid size-10 place-items-center rounded-xl bg-accent/10 text-accent">
                <Icon name={icon} className="size-5" />
              </span>
              <h3 className="mt-5 text-[17px] font-bold tracking-tight">{t(title)}</h3>
              <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{t(body)}</p>
            </div>
          ))}
        </div>
      </Container>
    </section>
  );
}

const SAFETY_ICONS: IconName[] = ['clock', 'shield', 'refresh', 'check', 'bolt', 'link'];

const SAFETY = [
  ['A deadline', 'Add a send-by time. If the target never comes, it still goes out at the market rate.'],
  ['A stop-loss', 'Set a floor. If the rate drops that far, it sends before things get worse.'],
  ['Cancel for a refund', 'Your deposit goes back to your wallet, in full, the moment you cancel.'],
  ['Never pays twice', 'Each snipe can only start sending once, and retries reuse the same payout key.'],
  ['Never on a stale price', 'If the oracle is slow, nothing fires until a fresh reading confirms the rate.'],
  ['Proof for everything', 'Every deposit, payout and refund is a public Stellar transaction you can open.'],
];

function Safety() {
  return (
    <section id="safety" className="scroll-mt-16 border-t border-line bg-surface">
      <Container className="grid gap-10 py-24 lg:grid-cols-[300px_1fr] lg:gap-16" reveal>
        <div>
          <h2 className="text-[34px] leading-tight font-bold tracking-tight">{t('If the market doesn’t cooperate')}</h2>
          <p className="mt-4 text-[15px] leading-relaxed text-muted">{t('Waiting for a better rate shouldn’t mean taking new risks.')}</p>
        </div>
        <div>
          <dl className="grid gap-x-12 sm:grid-cols-2">
            {SAFETY.map(([title, body], i) => (
              <div key={title} className="border-t border-line py-6">
                <dt className="flex items-center gap-2.5 text-[16px] font-bold tracking-tight">
                  <Icon name={SAFETY_ICONS[i]} className="size-4 text-accent" />
                  {t(title)}
                </dt>
                <dd className="mt-1.5 text-[14px] leading-relaxed text-muted">{t(body)}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-10 text-[14px] leading-relaxed text-muted">
            {tn('Built on {stellar} for settlement, {reflector} for prices, {fystack} for the payout wallet, and {cavos} or a {passkey} for sign-in without a seed phrase.', {
              stellar: <span key="s" className="font-semibold text-fg">Stellar</span>,
              reflector: <span key="r" className="font-semibold text-fg">Reflector</span>,
              fystack: <span key="f" className="font-semibold text-fg">Fystack</span>,
              cavos: <span key="c" className="font-semibold text-fg">Cavos</span>,
              passkey: <span key="p" className="font-semibold text-fg">passkey</span>,
            }) as ReactNode[]}
          </p>
        </div>
      </Container>
    </section>
  );
}

function Closing({ loggedIn, onLogin, webgl, still }: { loggedIn: boolean; onLogin: () => void; webgl: boolean; still: boolean }) {
  return (
    <section>
      <Container className="py-20" reveal>
        <div className="relative overflow-hidden rounded-3xl bg-navy px-7 py-12 text-white sm:px-12 sm:py-14">
          <div aria-hidden className="closing-glow pointer-events-none absolute inset-0" />
          <div className="relative grid items-center gap-8 md:grid-cols-[1.3fr_1fr]">
            <div className="max-w-xl">
              <h2 className="text-[34px] leading-tight font-bold tracking-tight sm:text-[42px]">{t('Pick a rate. Then stop watching it.')}</h2>
              <p className="mt-3 text-[15px] leading-relaxed text-white/70">{t('Set one up in under a minute. Cancel any time for a full refund.')}</p>
              <button onClick={onLogin} className="mt-7 h-12 rounded-full bg-white px-7 text-[15px] font-semibold text-navy hover:bg-white/90 press">
                {t(loggedIn ? 'Your wallet' : 'Log in')}
              </button>
            </div>
            {webgl && (
              <div aria-hidden className="relative h-52 md:h-64">
                <Suspense>
                  <Mark3D still={still} />
                </Suspense>
              </div>
            )}
          </div>
        </div>
      </Container>
    </section>
  );
}

function Footer() {
  return (
    <footer className="border-t border-line">
      <Container className="flex flex-wrap items-center justify-between gap-3 py-8 text-[13px] text-faint">
        <span className="flex items-center gap-2.5">
          <LogoMark className="h-4 w-auto" /> RateSniper · {t('Built on Stellar testnet')}
        </span>
        <nav className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <a href="#/faq" className="hover:text-fg">
            {t('FAQ')}
          </a>
          <a href="#/privacy" className="hover:text-fg">
            {t('Privacy')}
          </a>
          <a href="#/terms" className="hover:text-fg">
            {t('Terms')}
          </a>
          <a href={REPO} target="_blank" rel="noreferrer" className="hover:text-fg">
            {t('Source on GitHub')}
          </a>
        </nav>
      </Container>
    </footer>
  );
}

function PaidToast({ pair, now }: { pair: Pair; now?: number }) {
  return (
    <div aria-hidden className="paid-toast absolute -bottom-6 -left-6 hidden w-64 items-center gap-3 rounded-2xl border border-line bg-surface p-3.5 shadow-[0_18px_40px_-20px_rgba(12,35,64,0.45)] xl:flex">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-positive/12 text-positive">
        <Icon name="check" className="size-4" />
      </span>
      <div className="min-w-0">
        <p className="text-[13px] font-semibold">{t('Target hit, payout sent')}</p>
        <p className="num truncate text-[12px] text-muted">{now ? `${PAIR_BY_ID[pair].prefix}${formatAmount(200 * now * 1.004)} · ${t('to {name}', { name: 'Maria' })}` : t('to {name}', { name: 'Maria' })}</p>
      </div>
    </div>
  );
}
