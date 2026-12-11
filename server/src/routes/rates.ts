import { Router } from 'express';
import { getHistory, RANGES, type Range } from '../services/history.js';
import { getRates } from '../services/reflector.js';
import { PAIRS, type Pair } from '../types.js';

export const ratesRouter = Router();

ratesRouter.get('/', async (_req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json(await getRates());
  } catch (err) {
    next(err);
  }
});

ratesRouter.get('/history', async (req, res, next) => {
  try {
    const pair = String(req.query.pair ?? '') as Pair;
    const range = String(req.query.range ?? '24h') as Range;
    if (!PAIRS.includes(pair)) {
      res.status(400).json({ error: `pair must be one of ${PAIRS.join(', ')}` });
      return;
    }
    if (!(range in RANGES)) {
      res.status(400).json({ error: `range must be one of ${Object.keys(RANGES).join(', ')}` });
      return;
    }
    res.set('Cache-Control', 'no-store');
    res.json({ pair, range, points: await getHistory(pair, range) });
  } catch (err) {
    next(err);
  }
});
