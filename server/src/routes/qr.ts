import { Router } from 'express';
import { gaianConfigured } from '../config.js';
import { NEEDS_SIGN_IN, sessionAccount } from '../services/auth.js';
import { checkQr } from '../services/gaian.js';
import { QrError } from '../services/qr.js';
import { PAIRS, type Pair } from '../types.js';

export const qrRouter = Router();

// Who a QR code pays, so the sender can check the name before depositing.
qrRouter.post('/', async (req, res, next) => {
  try {
    if (!gaianConfigured) return void res.status(503).json({ error: 'QR payouts are not set up on this server' });
    if (!(await sessionAccount(req))) return void res.status(401).json(NEEDS_SIGN_IN);
    const { qr, pair = 'USD/PHP' } = (req.body ?? {}) as { qr?: unknown; pair?: unknown };
    if (!PAIRS.includes(pair as Pair)) return void res.status(400).json({ error: `pair must be one of ${PAIRS.join(', ')}` });
    if (typeof qr !== 'string' || !qr.trim() || qr.length > 512) return void res.status(400).json({ error: "That doesn't look like a payment QR code" });
    res.json(await checkQr(qr, pair as Pair));
  } catch (err) {
    if (err instanceof QrError) return void res.status(400).json({ error: err.message });
    next(err);
  }
});
