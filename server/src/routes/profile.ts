import { Router, type ErrorRequestHandler } from 'express';
import { AuthError, NEEDS_SIGN_IN, sessionAccount } from '../services/auth.js';
import { askReset, confirmOf, newPasskeyChallenge, setPasskey, stopReset } from '../services/confirm.js';
import { isPasskeyWallet } from '../services/passkey.js';
import { parseProfile, phoneAllowed, ProfileError, profileOf, saveProfile } from '../services/profile.js';

export const profileRouter = Router();

// Always the logged in wallet's own profile.
profileRouter.use(async (req, res, next) => {
  try {
    const account = await sessionAccount(req);
    if (!account) return void res.status(401).json(NEEDS_SIGN_IN);
    res.locals.account = account;
    res.setHeader('Cache-Control', 'no-store');
    next();
  } catch (err) {
    next(err);
  }
});

async function view(owner: string) {
  const [profile, key] = await Promise.all([profileOf(owner), confirmOf(owner)]);
  const builtIn = isPasskeyWallet(owner);
  return { profile, phoneAllowed, passkey: { builtIn, set: builtIn || Boolean(key), keyId: key?.keyId, since: key?.since, resetAt: key?.resetAt } };
}

profileRouter.get('/', async (_req, res) => {
  res.json(await view(res.locals.account));
});

profileRouter.put('/', async (req, res) => {
  await saveProfile(res.locals.account, parseProfile(req.body));
  res.json(await view(res.locals.account));
});

profileRouter.post('/passkey/challenge', async (_req, res) => {
  res.json({ challenge: await newPasskeyChallenge(res.locals.account) });
});

profileRouter.post('/passkey', async (req, res) => {
  await setPasskey(res.locals.account, (req.body ?? {}) as Record<string, unknown>);
  res.json(await view(res.locals.account));
});

profileRouter.post('/passkey/reset', async (req, res) => {
  await askReset(res.locals.account, req.body?.proof);
  res.json(await view(res.locals.account));
});

profileRouter.delete('/passkey/reset', async (_req, res) => {
  await stopReset(res.locals.account);
  res.json(await view(res.locals.account));
});

const onError: ErrorRequestHandler = (err, _req, res, next) => {
  if (err instanceof ProfileError) return void res.status(400).json({ error: err.message });
  if (err instanceof AuthError) return void res.status(403).json({ error: err.message });
  next(err);
};
profileRouter.use(onError);
