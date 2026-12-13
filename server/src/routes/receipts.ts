import { Router } from 'express';
import { maskAccount } from '../services/qr.js';
import { firstName } from '../services/profile.js';
import { getSnipe } from '../store.js';
import type { Snipe } from '../types.js';

export const receiptsRouter = Router();

// What a shared receipt shows. Anyone with the link can open it, so it carries
// no wallet addresses beyond a masked recipient, and only the sender's first name.
function maskRecipient(s: Snipe) {
  const r = s.recipient;
  if (r.kind === 'stellar') return { kind: 'stellar' as const, label: `${r.address.slice(0, 4)}…${r.address.slice(-4)}` };
  const first = r.accountName.trim().split(/\s+/)[0] ?? '';
  return { kind: 'bank' as const, label: `${r.bank} ${maskAccount(r.accountNumber)}`, name: first };
}

// why a local payout failed is the owner's business, so only the state is shown
function localPart(s: Snipe) {
  const l = s.local;
  if (!l) return s.recipient.kind === 'bank' && s.recipient.qr ? { status: 'PAYING' as const } : undefined;
  return { status: l.status, amount: l.amount, rate: l.rate, feeUsd: l.feeUsd, usdc: l.usdc, orderId: l.orderId, txHash: l.txHash, explorerUrl: l.explorerUrl };
}

export function publicReceipt(s: Snipe) {
  const p = s.payout!;
  return {
    id: s.id,
    pair: s.pair,
    amount: s.amount,
    targetRate: s.targetRate,
    executedRate: s.executedRate,
    createdRate: s.createdRate,
    triggerReason: s.triggerReason ?? 'target',
    demo: s.triggeredBy === 'demo',
    funded: Boolean(s.deposit?.txHash),
    month: s.month,
    createdAt: s.createdAt,
    executedAt: s.executedAt ?? s.triggeredAt,
    recipient: maskRecipient(s),
    payout: { asset: p.asset, amount: p.amount, provider: p.provider, txHash: p.txHash, explorerUrl: p.explorerUrl },
    local: localPart(s),
  };
}

receiptsRouter.get('/:id', async (req, res, next) => {
  try {
    const s = await getSnipe(String(req.params.id).slice(0, 80));
    // only finished payouts have a receipt; anything else looks the same as "not found"
    if (!s || s.kind === 'plan' || s.kind === 'alert' || s.status !== 'EXECUTED' || s.payout?.status !== 'SUCCESS') {
      return void res.status(404).json({ error: 'No receipt here. It may not be paid yet, or the link is wrong.' });
    }
    res.json({ ...publicReceipt(s), sender: await firstName(s.owner) });
  } catch (err) {
    next(err);
  }
});
