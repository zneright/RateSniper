import { Router } from 'express';
import { StrKey } from '@stellar/stellar-sdk';
import { testAlert } from '../services/alerts.js';
import { createLinkCode, linkStatus, notifyOwner, telegramEnabled, unlink } from '../services/telegram.js';

export const telegramRouter = Router();

// Alerts follow a wallet, so guests (one shared demo owner) can't link.
function ownerOf(value: unknown): string | null {
  return typeof value === 'string' && StrKey.isValidEd25519PublicKey(value) ? value : null;
}

telegramRouter.get('/', async (req, res) => {
  const owner = ownerOf(req.query.owner);
  if (!owner) return res.status(400).json({ error: 'owner must be a Stellar address' });
  res.json(await linkStatus(owner));
});

telegramRouter.post('/link', async (req, res) => {
  const owner = ownerOf(req.body?.owner);
  if (!owner) return res.status(400).json({ error: 'Sign in to connect Telegram' });
  if (!telegramEnabled()) return res.status(503).json({ error: 'Telegram alerts are not set up on this server' });
  const out = await createLinkCode(owner);
  if (!out.url) return res.status(503).json({ error: 'The Telegram bot is still starting, try again in a few seconds' });
  res.json(out);
});

telegramRouter.post('/test', async (req, res) => {
  const owner = ownerOf(req.body?.owner);
  if (!owner) return res.status(400).json({ error: 'owner must be a Stellar address' });
  const sent = await notifyOwner(owner, testAlert());
  if (!sent) return res.status(409).json({ error: 'Telegram isn\'t connected for this wallet' });
  res.json({ ok: true });
});

telegramRouter.delete('/', async (req, res) => {
  const owner = ownerOf(req.query.owner);
  if (!owner) return res.status(400).json({ error: 'owner must be a Stellar address' });
  res.json({ removed: await unlink(owner) });
});
