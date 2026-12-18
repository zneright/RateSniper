import { useEffect, useState, type ReactNode } from 'react';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { Logo } from '../components/Logo';
import { ThemeToggle } from '../components/ThemeToggle';
import { getLang, t } from '../i18n';

export type InfoPage = 'faq' | 'privacy' | 'terms';

const REPO = 'https://github.com/zneright/RateSniper';
const UPDATED = 'December 18, 2026';

type Group = { title: string; items: [string, string][] };

const FAQ: Group[] = [
  {
    title: 'Getting started',
    items: [
      ['What is RateSniper?', 'RateSniper sends money to your family when the exchange rate is good. You pick the rate you want, and it watches the market for you, day and night.'],
      ['How does it work?', "Pick the rate you want, add your family's payment QR code and deposit once. RateSniper checks the rate every minute and sends the money the moment your rate arrives."],
      ['What does my family need?', 'Only the payment QR code they already use to receive money, like GCash, Maya, Pix, Mercado Pago, Yape or Nequi. They don\'t need to install anything or sign up.'],
      ['Do I need a crypto wallet or a seed phrase?', 'No. Sign in with Google, email or a passkey, and a wallet is made for you. There are no secret words to write down.'],
      ['Can I use it with real money yet?', 'Not yet. RateSniper runs on the Stellar test network with test money, and family payouts run in Gaian\'s test mode, so no one is paid for real today.'],
    ],
  },
  {
    title: 'Sending money',
    items: [
      ['Which countries can I send to?', 'Your family can be paid in their own currency by QR code in the Philippines, Brazil, Argentina, Peru and Colombia. You can also send to any Stellar wallet. For Turkey, Mexico, India, Nigeria and Kenya, you can set a rate alert.'],
      ['Which QR codes work?', 'The QR code your family uses to receive any amount. One-time codes and codes with a fixed amount, like a bill, don\'t work, because the payment waits for your rate.'],
      ['How much can I send?', 'From 0.01 up to 10,000 US dollars per transfer.'],
      ['How fast does my family get the money?', 'RateSniper checks the rate every minute. Once your rate arrives, the payment itself takes only seconds.'],
      ['Can I send money every month?', 'Yes, with a monthly plan of 2 to 12 months. Each month waits up to the number of days you choose for your rate, then sends at the market rate, so the money always arrives.'],
      ['What if a payment fails?', 'Your deposit comes back to your wallet by itself. You don\'t need to ask.'],
    ],
  },
  {
    title: 'Rates',
    items: [
      ['Where does the rate come from?', 'From Reflector, a price feed on the Stellar network. RateSniper only sends on a fresh price, never on an old one.'],
      ['What if my rate never comes?', 'Set a last day, up to 90 days ahead, or a lowest rate you can accept. If either is reached, the money is sent at the market rate. You can also cancel and get your deposit back.'],
      ['Can I change my rate later?', 'Yes, while it\'s waiting. You can change the rate, the last day and the lowest rate. Changing who gets paid needs your passkey.'],
      ['Can I just get told when the rate is good?', 'Yes. Choose "Just alert me" and you get a Telegram message when your rate arrives. Nothing is sent, so you decide what to do.'],
    ],
  },
  {
    title: 'Your money and safety',
    items: [
      ['Who holds my money while it waits?', 'A smart contract on Stellar, not a person. It can only send the money back to you, or on to your family through our payout wallet. Nobody can change that.'],
      ['Can I cancel and get my money back?', 'Yes, any time before it\'s sent. Cancel in the app, or take it back with your own wallet. The contract lets your wallet do that without our server.'],
      ['Why do I need a passkey?', 'Your passkey is your fingerprint, face or screen lock. It confirms every deposit and any change to who gets paid, so someone who gets your login still can\'t send your money.'],
      ['Why is there an ID check?', 'Our payout partner, Gaian, needs it before paying a QR code. You do it on Gaian\'s own page, and your documents never reach RateSniper.'],
      ['Has the smart contract been audited?', 'Not yet. It has its own tests and every step has been tried on the test network, but it hasn\'t had an outside audit.'],
    ],
  },
  {
    title: 'Fees',
    items: [
      ['How much does it cost?', 'Nothing while RateSniper runs on the test network. Each Stellar transaction has a tiny network fee, paid in test money.'],
      ['Does my family get the full amount?', 'Yes. Your family gets the amount shown at the rate that was reached.'],
    ],
  },
  {
    title: 'Alerts and receipts',
    items: [
      ['How do Telegram alerts work?', 'Press Connect Telegram on the Home screen. You get a message when your transfer starts waiting, is sent, fails or is refunded. You can turn it off any time.'],
      ['Can I share a receipt?', 'Yes. Every sent transfer has a receipt link you can share. It shows the amount and rate, your first name and only the last digits of the account.'],
      ['Which languages does RateSniper speak?', 'English, Spanish, Filipino and Turkish. Change it from the globe button at the top.'],
    ],
  },
];

export default function Info({ page, onOpenApp }: { page: InfoPage; onOpenApp: () => void }) {
  const lang = getLang();
  const title = page === 'faq' ? t('Questions and answers') : page === 'privacy' ? t('Privacy policy') : t('Terms of use');

  useEffect(() => {
    document.title = `${title} · RateSniper`;
    window.scrollTo({ top: 0 });
  }, [title]);

  return (
    <div className="min-h-screen bg-bg text-fg">
      <header className="mx-auto flex max-w-2xl items-center justify-between px-5 py-5">
        <button type="button" onClick={onOpenApp} aria-label={t('Open RateSniper')}>
          <Logo />
        </button>
        <div className="flex items-center gap-1">
          <LanguageSwitcher compact />
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-5 pb-16">
        <nav className="mb-8 flex gap-1 text-[13px] font-medium">
          {(['faq', 'privacy', 'terms'] as const).map((p) => (
            <a
              key={p}
              href={`#/${p}`}
              aria-current={p === page ? 'page' : undefined}
              className={`rounded-full px-3.5 py-1.5 ${p === page ? 'bg-raised text-fg' : 'text-muted hover:text-fg'}`}
            >
              {p === 'faq' ? t('FAQ') : p === 'privacy' ? t('Privacy') : t('Terms')}
            </a>
          ))}
        </nav>

        <h1 className="text-[28px] font-semibold tracking-tight">{title}</h1>
        {page !== 'faq' && <p className="mt-1 text-[13px] text-faint">{t('Last updated {date}', { date: UPDATED })}</p>}
        {page !== 'faq' && lang !== 'en' && (
          <p className="mt-4 rounded-xl border border-line bg-surface px-4 py-3 text-[13px] text-muted">{t('This page is in English, and the English text is the one that applies.')}</p>
        )}

        <div className="mt-8">
          {page === 'faq' && <Faq />}
          {page === 'privacy' && <Privacy />}
          {page === 'terms' && <Terms />}
        </div>

        <p className="mt-12 border-t border-line pt-6 text-[13px] text-faint">
          {page === 'faq' ? t('Still have a question?') : t('Questions?')}{' '}
          <a href={`${REPO}/issues`} target="_blank" rel="noreferrer" className="font-medium text-accent hover:underline">
            {t('Ask on GitHub')}
          </a>
          {' · '}
          {t("Please don't post personal details there.")}
        </p>
      </main>
    </div>
  );
}

function Faq() {
  const [query, setQuery] = useState('');
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const groups = FAQ.map((g) => ({
    title: g.title,
    items: g.items.filter(([q, a]) => {
      const text = `${t(q)} ${t(a)}`.toLowerCase();
      return words.every((w) => text.includes(w));
    }),
  })).filter((g) => g.items.length);

  return (
    <>
      <label className="relative mb-8 block">
        <span className="sr-only">{t('Search questions')}</span>
        <svg aria-hidden viewBox="0 0 24 24" className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-faint" fill="none" stroke="currentColor" strokeWidth="1.8">
          <circle cx="11" cy="11" r="6.5" />
          <path d="m20 20-4.2-4.2" />
        </svg>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('Search questions')}
          className="h-12 w-full rounded-full border border-line bg-surface pr-4 pl-11 text-[15px] outline-none placeholder:text-faint focus:border-accent focus-visible:ring-3 focus-visible:ring-accent/20"
        />
      </label>

      {groups.length === 0 && <p className="rounded-2xl border border-line bg-surface px-5 py-10 text-center text-[14px] text-muted">{t('No questions match that. Try another word.')}</p>}

      {groups.map((g) => (
        <section key={g.title} className="mb-8">
          <h2 className="mb-3 text-[13px] font-semibold tracking-wide text-faint uppercase">{t(g.title)}</h2>
          <div className="divide-y divide-line rounded-2xl border border-line bg-surface">
            {g.items.map(([q, a]) => (
              <details key={q} open={words.length > 0} className="group px-5 py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[15px] font-medium [&::-webkit-details-marker]:hidden">
                  {t(q)}
                  <span aria-hidden className="text-faint transition-transform group-open:rotate-45">+</span>
                </summary>
                <p className="mt-2 text-[14px] leading-relaxed text-muted">{t(a)}</p>
              </details>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-8">
      <h2 className="mb-2 text-[17px] font-semibold">{title}</h2>
      <div className="space-y-2 text-[14px] leading-relaxed text-muted [&_li]:ml-5 [&_li]:list-disc [&_strong]:font-medium [&_strong]:text-fg">{children}</div>
    </section>
  );
}

function Privacy() {
  return (
    <>
      <Section title="The short version">
        <p>
          RateSniper is a hackathon project on Stellar testnet. We keep only what the app needs to send a snipe, we encrypt the personal parts, we don't use
          analytics or ads, and we don't sell anything about you.
        </p>
      </Section>

      <Section title="What we keep">
        <ul>
          <li>
            <strong>Your wallet address.</strong> It is public on Stellar anyway. When you sign in, your wallet signs a one-time message to prove it's yours.
          </li>
          <li>
            <strong>Your profile:</strong> your name, your country and, if you add it, your phone number. The name and phone are encrypted before they're
            stored. Your first name appears on receipts you choose to share.
          </li>
          <li>
            <strong>Your snipes:</strong> the amount, rates, dates, status and transaction hashes. Who gets paid (bank, account number, name and the QR code
            text) is encrypted before it's stored. Shared receipts show the account number masked.
          </li>
          <li>
            <strong>Your passkey's public key.</strong> Your fingerprint, face or screen lock never leaves your device.
          </li>
          <li>
            <strong>Telegram, if you connect it:</strong> your chat id, your Telegram first name and your language, so the bot can message you. Disconnect it
            and the link is deleted.
          </li>
          <li>
            <strong>Your ID check with Gaian:</strong> only which Gaian user belongs to your wallet. Your documents go straight to Gaian and never reach our
            server.
          </li>
        </ul>
      </Section>

      <Section title="What stays in your browser">
        <p>
          Your language, light or dark mode, your sign-in session, your passkey wallet's details, your escrow deposits and a draft snipe from the home page.
          We don't set tracking cookies.
        </p>
      </Section>

      <Section title="What is public">
        <p>
          Every deposit, payout and refund is a Stellar transaction, which anyone can see on the network. It shows wallet addresses and amounts, not names.
        </p>
      </Section>

      <Section title="Who else is involved">
        <ul>
          <li>
            <strong>Cavos</strong> signs you in with Google or email and holds that wallet's login.
          </li>
          <li>
            <strong>Gaian</strong> runs the ID check and pays QR codes (sandbox).
          </li>
          <li>
            <strong>Fystack</strong> runs the payout wallet (sandbox).
          </li>
          <li>
            <strong>Telegram</strong> delivers alerts, if you connect it.
          </li>
          <li>
            <strong>Render</strong> hosts our server and database, and <strong>Vercel</strong> hosts this site.
          </li>
          <li>
            <strong>Reflector</strong> and the <strong>Stellar network</strong> give us prices and carry the transactions.
          </li>
        </ul>
        <p>Each has its own privacy policy.</p>
      </Section>

      <Section title="How long we keep it, and deleting it">
        <p>
          This is a demo, and its data can be reset at any time. To have your profile, snipes or Telegram link deleted sooner, ask on GitHub without posting
          personal details, and we'll reply with a private way to confirm it's your wallet. We can't delete transactions from the Stellar network.
        </p>
      </Section>
    </>
  );
}

function Terms() {
  return (
    <>
      <Section title="A demo on test networks">
        <p>
          RateSniper runs on Stellar testnet and in Gaian's and Fystack's sandboxes. Test XLM and test USDC have no value, and no real bank account or wallet
          is paid. Please don't send real money to any address you see here.
        </p>
      </Section>

      <Section title="Not a financial service">
        <p>
          RateSniper is a hackathon project, not a licensed money transfer service, bank or exchange. Nothing here is financial advice, and no rate shown is a
          promise of what you would get.
        </p>
      </Section>

      <Section title="Your wallet is yours">
        <p>
          You are responsible for your wallet, your sign-in and your passkey. We can't recover a lost wallet or reverse a transaction on Stellar.
        </p>
      </Section>

      <Section title="Fair use">
        <p>
          Don't use RateSniper to break the law, attack the service or other users, or get around its limits. We may block wallets that do.
        </p>
      </Section>

      <Section title="No guarantees">
        <p>
          The app and its smart contract are provided as they are, without warranty. The contract has not been audited. The demo can change, reset or stop
          at any time, and its data can be deleted.
        </p>
      </Section>

      <Section title="Other services">
        <p>Cavos, Gaian, Fystack, Telegram, Render, Vercel and Reflector have their own terms, which apply when you use them through RateSniper.</p>
      </Section>

      <Section title="Open source">
        <p>
          The code is MIT licensed at{' '}
          <a href={REPO} target="_blank" rel="noreferrer" className="font-medium text-accent hover:underline">
            github.com/zneright/RateSniper
          </a>
          . If you run your own copy, you are responsible for it.
        </p>
      </Section>
    </>
  );
}
