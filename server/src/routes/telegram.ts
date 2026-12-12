import { Router, type Request } from 'express';
import { StrKey } from '@stellar/stellar-sdk';
import { testAlert } from '../services/alerts.js';
import { NEEDS_SIGN_IN, sessionAccount } from '../services/auth.js';
import { createLinkCode, linkStatus, notifyOwner, telegramEnabled, unlink } from '../services/telegram.js';

export const telegramRouter = Router();

// Alerts follow a wallet, so guests (one shared demo owner) can't link,
// and only the signed-in wallet itself can see or change its link.
async function ownerOf(value: unknown, req: Request): Promise<string | null> {
  if (typeof value !== 'string' || !StrKey.isValidEd25519PublicKey(value)) return null;
  return (await sessionAccount(req)) === value ? value : null;
}

telegramRouter.get('/', async (req, res) => {
  const owner = await ownerOf(req.query.owner, req);
  if (!owner) return res.status(401).json(NEEDS_SIGN_IN);
  res.json(await linkStatus(owner));
});

telegramRouter.post('/link', async (req, res) => {
  const owner = await ownerOf(req.body?.owner, req);
  if (!owner) return res.status(401).json(NEEDS_SIGN_IN);
  if (!telegramEnabled()) return res.status(503).json({ error: 'Telegram alerts are not set up on this server' });
  const out = await createLinkCode(owner, req.body?.lang);
  if (!out.url) return res.status(503).json({ error: 'The Telegram bot is still starting, try again in a few seconds' });
  res.json(out);
});

telegramRouter.post('/test', async (req, res) => {
  const owner = await ownerOf(req.body?.owner, req);
  if (!owner) return res.status(401).json(NEEDS_SIGN_IN);
  const sent = await notifyOwner(owner, testAlert);
  if (!sent) return res.status(409).json({ error: 'Telegram isn\'t connected for this wallet' });
  res.json({ ok: true });
});

telegramRouter.delete('/', async (req, res) => {
  const owner = await ownerOf(req.query.owner, req);
  if (!owner) return res.status(401).json(NEEDS_SIGN_IN);
  res.json({ removed: await unlink(owner) });
});
