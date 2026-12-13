import { onSnipeChange } from '../store.js';
import type { Pair, Snipe } from '../types.js';
import { notifyOwner, telegramEnabled } from './telegram.js';
import { config } from '../config.js';
import { tl, type Lang } from '../i18n.js';

const QUOTE: Record<Pair, { prefix: string; decimals: number; perUsd: boolean }> = {
  'USD/PHP': { prefix: '₱', decimals: 3, perUsd: true },
  'USD/TRY': { prefix: '₺', decimals: 4, perUsd: true },
  'XLM/USD': { prefix: '$', decimals: 4, perUsd: false },
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const rate = (s: Snipe, v?: number) => (v === undefined ? '—' : v.toFixed(QUOTE[s.pair].decimals));
const usdc = (n: number) => `${n.toFixed(2)} USDC`;
const link = (url: string | undefined, text: string) => (url ? `\n<a href="${esc(url)}">${text}</a>` : '');

function recipient(s: Snipe) {
  const r = s.recipient;
  if (r.kind === 'stellar') return `<code>${r.address.slice(0, 5)}…${r.address.slice(-5)}</code>`;
  return `${esc(r.bank)} ••${esc(r.accountNumber.slice(-4))}`;
}

function savings(s: Snipe, L: Lang) {
  const q = QUOTE[s.pair];
  if (!s.createdRate || !s.executedRate) return '';
  const diff = s.executedRate - s.createdRate;
  if (Math.abs(diff / s.createdRate) < 0.00005) return '';
  const sign = diff >= 0 ? '+' : '−';
  const text = q.perUsd
    ? `${sign}${q.prefix}${Math.abs(diff * s.amount).toFixed(2)}`
    : `${sign}${Math.abs((diff / s.createdRate) * 100).toFixed(2)}%`;
  return `\n${tl(L, '{amount} vs the rate when you set it', { amount: text })}`;
}

const HEADLINE = {
  target: 'Target hit',
  deadline: 'Deadline reached',
  'stop-loss': 'Stop-loss hit',
} as const;

function paid(s: Snipe, L: Lang) {
  const reason = tl(L, HEADLINE[s.triggerReason ?? 'target']);
  const demo = s.triggeredBy === 'demo' ? tl(L, ' (demo)') : '';
  const month = s.month ? tl(L, ' · month {n}', { n: s.month }) : '';
  return (
    `<b>${tl(L, '{reason}, payout sent', { reason })}${demo}${month}</b>\n` +
    `${tl(L, '{pair} at {rate}', { pair: s.pair, rate: rate(s, s.executedRate) })}\n` +
    tl(L, '{amount} to {to}', { amount: usdc(s.amount), to: recipient(s) }) +
    savings(s, L) +
    link(s.payout?.explorerUrl, tl(L, 'View transaction')) +
    link(`${config.publicAppUrl.replace(/\/$/, '')}/#/r/${s.id}`, tl(L, 'Receipt to share'))
  );
}

// Decide from one saved change whether it's worth a message. Each transition only
// happens once in the store, so nothing here has to remember what it already sent.
export function alertFor(prev: Snipe, next: Snipe, L: Lang = 'en'): string | null {
  const payoutDone = next.status === 'EXECUTED' && next.payout?.status === 'SUCCESS';
  const wasDone = prev.status === 'EXECUTED' && prev.payout?.status === 'SUCCESS';
  if (payoutDone && !wasDone) return paid(next, L);

  if (next.local?.status === 'COMPLETED' && prev.local?.status !== 'COMPLETED') {
    return (
      `<b>${tl(L, 'Peso payout completed')}</b>\n` +
      tl(L, '{amount} to {to}. This is Gaian\'s test system, so no real pesos moved.', { amount: `₱${(next.local.amount ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`, to: recipient(next) }) +
      link(next.local.explorerUrl, tl(L, 'View transaction'))
    );
  }

  if (next.status === 'ALERTED' && prev.status !== 'ALERTED') {
    return (
      `<b>${tl(L, 'Rate alert: {pair} hit {rate}', { pair: next.pair, rate: rate(next, next.executedRate) })}</b>\n` +
      tl(L, "That's at or above your {rate} target. Open RateSniper if you want to send now.", { rate: rate(next, next.targetRate) })
    );
  }

  if (next.status === 'FAILED' && prev.status !== 'FAILED') {
    return `<b>${tl(L, 'Snipe failed')}</b>\n${next.pair} ≥ ${rate(next, next.targetRate)}, ${usdc(next.amount)}\n${esc(tl(L, next.error ?? 'Payout could not be sent'))}${next.refundKey && !next.local ? `\n${tl(L, 'Nothing was sent. Your deposit is on its way back to your wallet.')}` : ''}`;
  }

  if (next.kind === 'plan' && prev.status === 'AWAITING_DEPOSIT' && next.status === 'WATCHING') {
    return (
      `<b>${tl(L, 'Monthly plan is live')}</b>\n${tl(L, '{n} months of {amount} to {to}.', { n: next.plan?.months ?? 0, amount: usdc(next.amount), to: recipient(next) })} ` +
      tl(L, 'Each month watches {pair} for {rate} for {days} days, then sends at the market rate.', { pair: next.pair, rate: rate(next, next.targetRate), days: next.plan?.windowDays ?? 0 }) +
      link(next.deposit?.explorerUrl, tl(L, 'Deposit'))
    );
  }
  if (next.kind === 'plan' && prev.status === 'WATCHING' && next.status === 'EXECUTED') {
    return `<b>${tl(L, 'Monthly plan finished')}</b>\n${tl(L, 'All {n} months have run.', { n: next.plan?.months ?? 0 })}`;
  }

  if (prev.status === 'AWAITING_DEPOSIT' && next.status === 'WATCHING') {
    return (
      `<b>${tl(L, 'Snipe is live')}</b>\n${tl(L, 'Watching {pair} for {rate} or better.', { pair: next.pair, rate: rate(next, next.targetRate) })} ` +
      `${tl(L, '{amount} to {to}', { amount: usdc(next.amount), to: recipient(next) })}.` +
      link(next.deposit?.explorerUrl, tl(L, 'Deposit'))
    );
  }

  if (next.status === 'WATCHING' && prev.status === 'WATCHING' && next.editedAt && next.editedAt !== prev.editedAt) {
    if (next.kind === 'alert') return `<b>${tl(L, 'Alert updated')}</b>\n${tl(L, 'Watching {pair} for {rate} or better.', { pair: next.pair, rate: rate(next, next.targetRate) })}`;
    const nets = [
      next.sendBy ? tl(L, 'send by {date} UTC', { date: new Date(next.sendBy).toUTCString().slice(5, 22) }) : null,
      next.floorRate ? tl(L, 'stop-loss {rate}', { rate: rate(next, next.floorRate) }) : null,
    ].filter(Boolean);
    return (
      `<b>${tl(L, 'Snipe updated')}</b>\n${tl(L, 'Now watching {pair} for {rate} or better.', { pair: next.pair, rate: rate(next, next.targetRate) })} ` +
      `${tl(L, '{amount} to {to}', { amount: usdc(next.amount), to: recipient(next) })}.` +
      (nets.length ? `\n${nets.join(' · ')}` : '')
    );
  }

  if (next.refund?.status === 'SUCCESS' && prev.refund?.status !== 'SUCCESS') {
    const title = next.status === 'FAILED' ? 'Payout failed, deposit refunded' : 'Snipe cancelled, deposit refunded';
    return `<b>${tl(L, title)}</b>\n${tl(L, '{amount} XLM back in your wallet', { amount: next.refund.amount })}` + link(next.refund.explorerUrl, tl(L, 'View transaction'));
  }

  if (prev.status === 'AWAITING_DEPOSIT' && next.status === 'CANCELLED' && !next.deposit?.txHash && next.error) {
    return `<b>${tl(L, 'Snipe dropped')}</b>\n${esc(tl(L, next.error))}`;
  }

  return null;
}

export function startAlerts() {
  if (!telegramEnabled()) return;
  onSnipeChange((prev, next) => {
    // decide once in English, then write it in the wallet's language
    if (alertFor(prev, next)) void notifyOwner(next.owner, (lang) => alertFor(prev, next, lang) ?? '');
  });
}

export function testAlert(L: Lang = 'en') {
  return `<b>${tl(L, 'Test alert')}</b>\n${tl(L, "This is what a RateSniper alert looks like. You're all set.")}`;
}
