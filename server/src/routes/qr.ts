import { Router } from 'express';
import { gaianConfigured } from '../config.js';
import { NEEDS_SIGN_IN, sessionAccount } from '../services/auth.js';
import { checkQr } from '../services/gaian.js';
import { QrError } from '../services/qrph.js';

export const qrRouter = Router();

// Who a QR Ph code pays, so the sender can check the name before depositing.
qrRouter.post('/', async (req, res, next) => {
  try {
    if (!gaianConfigured) return void res.status(503).json({ error: 'QR payouts are not set up on this server' });
    if (!(await sessionAccount(req))) return void res.status(401).json(NEEDS_SIGN_IN);
    const qr = (req.body as { qr?: unknown } | undefined)?.qr;
    if (typeof qr !== 'string' || !qr.trim() || qr.length > 512) return void res.status(400).json({ error: "That doesn't look like a payment QR code" });
    res.json(await checkQr(qr));
  } catch (err) {
    if (err instanceof QrError) return void res.status(400).json({ error: err.message });
    next(err);
  }
});
