import { Router } from 'express';
import { AuthError, buildChallenge, endSession, verifyChallenge } from '../services/auth.js';

export const authRouter = Router();

authRouter.post('/challenge', async (req, res, next) => {
  try {
    res.json(await buildChallenge(String(req.body?.account ?? '')));
  } catch (err) {
    if (err instanceof AuthError) return void res.status(400).json({ error: err.message });
    next(err);
  }
});

// logging out ends the session here too, not only in the browser
authRouter.post('/logout', async (req, res, next) => {
  try {
    await endSession(req);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/token', async (req, res, next) => {
  try {
    const xdr = typeof req.body?.transaction === 'string' ? req.body.transaction.slice(0, 20_000) : '';
    if (!xdr) return void res.status(400).json({ error: 'transaction is required' });
    res.json(await verifyChallenge(xdr));
  } catch (err) {
    if (err instanceof AuthError) return void res.status(401).json({ error: err.message });
    next(err);
  }
});
