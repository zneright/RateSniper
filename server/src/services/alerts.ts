import { onSnipeChange } from '../store.js';
import type { Pair, Snipe } from '../types.js';
import { notifyOwner, telegramEnabled } from './telegram.js';
import { config } from '../config.js';

const QUOTE: Record<Pair, { prefix: string; decimals: number; perUsd: boolean }> = {
  'USD/PHP': { prefix: '₱', decimals: 3, perUsd: true },
  'USD/TRY': { prefix: '₺', decimals: 4, perUsd: true },
  'XLM/USD': { prefix: '$', decimals: 4, perUsd: false },
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const rate = (s: Snipe, v?: number) => (v === undefined ? '—' : v.toFixed(QUOTE[s.pair].decimals));
const usdc = (n: number) => `${n.toFixed(2)} USDC`;
const link = (url?: string, text = 'View transaction') => (url ? `\n<a href="${esc(url)}">${text}</a>` : '');

function recipient(s: Snipe) {
  const r = s.recipient;
  if (r.kind === 'stellar') return `<code>${r.address.slice(0, 5)}…${r.address.slice(-5)}</code>`;
  return `${esc(r.bank)} ••${esc(r.accountNumber.slice(-4))}`;
}

function savings(s: Snipe) {
  const q = QUOTE[s.pair];
  if (!s.createdRate || !s.executedRate) return '';
  const diff = s.executedRate - s.createdRate;
  if (Math.abs(diff / s.createdRate) < 0.00005) return '';
  const sign = diff >= 0 ? '+' : '−';
  const text = q.perUsd
    ? `${sign}${q.prefix}${Math.abs(diff * s.amount).toFixed(2)}`
    : `${sign}${Math.abs((diff / s.createdRate) * 100).toFixed(2)}%`;
  return `\n${text} vs the rate when you set it`;
}

const HEADLINE = {
  target: 'Target hit',
  deadline: 'Deadline reached',
  'stop-loss': 'Stop-loss hit',
} as const;

function paid(s: Snipe) {
  const reason = HEADLINE[s.triggerReason ?? 'target'];
  const demo = s.triggeredBy === 'demo' ? ' (demo)' : '';
  const month = s.month ? ` · month ${s.month}` : '';
  return (
    `<b>${reason}, payout sent${demo}${month}</b>\n` +
    `${s.pair} at ${rate(s, s.executedRate)}\n` +
    `${usdc(s.amount)} to ${recipient(s)}` +
    savings(s) +
    link(s.payout?.explorerUrl) +
    link(`${config.publicAppUrl.replace(/\/$/, '')}/#/r/${s.id}`, 'Receipt to share')
  );
}

// Decide from one saved change whether it's worth a message. Each transition only
// happens once in the store, so nothing here has to remember what it already sent.
export function alertFor(prev: Snipe, next: Snipe): string | null {
  const payoutDone = next.status === 'EXECUTED' && next.payout?.status === 'SUCCESS';
  const wasDone = prev.status === 'EXECUTED' && prev.payout?.status === 'SUCCESS';
  if (payoutDone && !wasDone) return paid(next);

  if (next.status === 'ALERTED' && prev.status !== 'ALERTED') {
    return (
      `<b>Rate alert: ${next.pair} hit ${rate(next, next.executedRate)}</b>\n` +
      `That's at or above your ${rate(next, next.targetRate)} target. Open RateSniper if you want to send now.`
    );
  }

  if (next.status === 'FAILED' && prev.status !== 'FAILED') {
    return `<b>Snipe failed</b>\n${next.pair} ≥ ${rate(next, next.targetRate)}, ${usdc(next.amount)}\n${esc(next.error ?? 'Payout could not be sent')}`;
  }

  if (next.kind === 'plan' && prev.status === 'AWAITING_DEPOSIT' && next.status === 'WATCHING') {
    return (
      `<b>Monthly plan is live</b>\n${next.plan?.months} months of ${usdc(next.amount)} to ${recipient(next)}. ` +
      `Each month watches ${next.pair} for ${rate(next, next.targetRate)} for ${next.plan?.windowDays} days, then sends at the market rate.` +
      link(next.deposit?.explorerUrl, 'Deposit')
    );
  }
  if (next.kind === 'plan' && prev.status === 'WATCHING' && next.status === 'EXECUTED') {
    return `<b>Monthly plan finished</b>\nAll ${next.plan?.months} months have run.`;
  }

  if (prev.status === 'AWAITING_DEPOSIT' && next.status === 'WATCHING') {
    return (
      `<b>Snipe is live</b>\nWatching ${next.pair} for ${rate(next, next.targetRate)} or better. ` +
      `${usdc(next.amount)} to ${recipient(next)}.` +
      link(next.deposit?.explorerUrl, 'Deposit')
    );
  }

  if (next.status === 'WATCHING' && prev.status === 'WATCHING' && next.editedAt && next.editedAt !== prev.editedAt) {
    if (next.kind === 'alert') return `<b>Alert updated</b>\nWatching ${next.pair} for ${rate(next, next.targetRate)} or better.`;
    const nets = [
      next.sendBy ? `send by ${new Date(next.sendBy).toUTCString().slice(5, 22)} UTC` : null,
      next.floorRate ? `stop-loss ${rate(next, next.floorRate)}` : null,
    ].filter(Boolean);
    return (
      `<b>Snipe updated</b>\nNow watching ${next.pair} for ${rate(next, next.targetRate)} or better. ` +
      `${usdc(next.amount)} to ${recipient(next)}.` +
      (nets.length ? `\n${nets.join(' · ')}` : '')
    );
  }

  if (next.refund?.status === 'SUCCESS' && prev.refund?.status !== 'SUCCESS') {
    return `<b>Snipe cancelled, deposit refunded</b>\n${next.refund.amount} XLM back in your wallet` + link(next.refund.explorerUrl);
  }

  if (prev.status === 'AWAITING_DEPOSIT' && next.status === 'CANCELLED' && !next.deposit?.txHash && next.error) {
    return `<b>Snipe dropped</b>\n${esc(next.error)}`;
  }

  return null;
}

export function startAlerts() {
  if (!telegramEnabled()) return;
  onSnipeChange((prev, next) => {
    if (next.owner === 'guest') return;
    const text = alertFor(prev, next);
    if (text) void notifyOwner(next.owner, text);
  });
}

export function testAlert() {
  return '<b>Test alert</b>\nThis is what a RateSniper alert looks like. You\'re all set.';
}
