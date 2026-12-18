import { useEffect, type ReactNode } from 'react';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { Logo } from '../components/Logo';
import { ThemeToggle } from '../components/ThemeToggle';
import { getLang, t } from '../i18n';

export type InfoPage = 'faq' | 'privacy' | 'terms';

const REPO = 'https://github.com/zneright/RateSniper';
const UPDATED = 'December 18, 2026';

const FAQ: [string, string][] = [
  ['What is RateSniper?', 'You pick the exchange rate you want and deposit once. RateSniper checks the rate every minute and sends the money to your family when it gets there.'],
  ['Is this real money?', "No. RateSniper runs on Stellar testnet and Gaian's sandbox. Test XLM has no value, and no real bank account or wallet is paid."],
  ['Where does the rate come from?', 'From Reflector, a price oracle on Stellar. A snipe only fires on a fresh price, never on an old or saved one.'],
  ['What if my rate never comes?', 'Set a last day or a lowest rate when you make the snipe. On the last day, or if the rate falls to your lowest rate, it sends at the market rate. You can also take your deposit back.'],
  ['Can I get my deposit back?', 'Yes, any time before it is sent. Cancel it in the app, or take it back with your own wallet. The escrow contract lets your wallet do that without our server.'],
  ['Who holds my money while it waits?', 'Our escrow contract on Stellar. It can only send the money back to you, or to the one payout wallet that was fixed when the contract was made. Nobody can change that.'],
  ['Where can my family be paid?', 'By payment QR code in the Philippines, Brazil, Argentina, Peru and Colombia, through Gaian. Or to any Stellar wallet.'],
  ['Do I need a seed phrase?', 'No. You sign in with Google, email or a passkey, and you get a Stellar wallet.'],
  ['Why do I need a passkey?', 'It confirms every deposit and any change to who gets paid, so someone with your login alone cannot send your money.'],
  ['Why is there an ID check?', "Gaian needs it before it pays a QR code. You do it on Gaian's own page, and your documents never reach RateSniper. In the demo you can skip it."],
  ['What does "Simulate rate hit" do?', 'It is there so you can try the app without waiting. It sends the snipe now, as if your rate had arrived.'],
  ['How do Telegram alerts work?', 'Press Connect Telegram on the Home screen. You get a message when a snipe goes live, is sent, fails or is refunded. You can turn it off any time.'],
  ['Has it been audited?', 'No. The contract has its own tests and every flow was run on testnet, but nobody has audited it. Do not use this code with real money.'],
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
          {t('Questions?')}{' '}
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
  return (
    <div className="divide-y divide-line rounded-2xl border border-line bg-surface">
      {FAQ.map(([q, a]) => (
        <details key={q} className="group px-5 py-4">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[15px] font-medium [&::-webkit-details-marker]:hidden">
            {t(q)}
            <span aria-hidden className="text-faint transition-transform group-open:rotate-45">+</span>
          </summary>
          <p className="mt-2 text-[14px] leading-relaxed text-muted">{t(a)}</p>
        </details>
      ))}
    </div>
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
