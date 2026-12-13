import { Router } from 'express';
import { gaianConfigured } from '../config.js';
import { NEEDS_SIGN_IN, sessionAccount } from '../services/auth.js';
import { IdentityError, identityOf, startCheck } from '../services/identity.js';

export const identityRouter = Router();

// Always the logged in wallet's own check. There is no way to ask about another one.
identityRouter.use(async (req, res, next) => {
  try {
    if (!gaianConfigured) return void res.status(503).json({ error: 'QR payouts are not set up on this server' });
    const account = await sessionAccount(req);
    if (!account) return void res.status(401).json(NEEDS_SIGN_IN);
    res.setHeader('Cache-Control', 'no-store');
    res.json(req.method === 'POST' ? await startCheck(account) : await identityOf(account));
  } catch (err) {
    if (err instanceof IdentityError) return void res.status(503).json({ error: err.message });
    next(err);
  }
});
