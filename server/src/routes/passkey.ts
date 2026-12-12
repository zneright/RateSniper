import { Router } from 'express';
import { AuthError } from '../services/auth.js';
import { createWallet, isPasskeyWallet, passkeyBalance, passkeyChallenge, PasskeyError, passkeySignIn } from '../services/passkey.js';

export const passkeyRouter = Router();

passkeyRouter.post('/challenge', async (_req, res, next) => {
  try {
    res.json({ challenge: await passkeyChallenge() });
  } catch (err) {
    next(err);
  }
});

passkeyRouter.post('/wallets', async (req, res) => {
  try {
    const xdr = typeof req.body?.signedXdr === 'string' ? req.body.signedXdr.slice(0, 20_000) : '';
    if (!xdr) return void res.status(400).json({ error: 'signedXdr is required' });
    res.status(201).json(await createWallet(xdr));
  } catch (err) {
    if (err instanceof PasskeyError) return void res.status(400).json({ error: err.message });
    console.error('[passkey] wallet not created:', (err as Error).message);
    res.status(502).json({ error: "Couldn't put your wallet on the network just now. Try again in a minute." });
  }
});

passkeyRouter.post('/token', async (req, res, next) => {
  try {
    res.json(await passkeySignIn(req.body));
  } catch (err) {
    if (err instanceof AuthError) return void res.status(401).json({ error: err.message });
    next(err);
  }
});

passkeyRouter.get('/balance/:address', async (req, res, next) => {
  try {
    if (!isPasskeyWallet(req.params.address)) return void res.status(400).json({ error: 'Not a passkey wallet' });
    res.json({ xlm: await passkeyBalance(req.params.address) });
  } catch (err) {
    next(err);
  }
});
