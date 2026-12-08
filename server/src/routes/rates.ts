import { Router } from 'express';
import { getRates } from '../services/reflector.js';

export const ratesRouter = Router();

ratesRouter.get('/', async (_req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json(await getRates());
  } catch (err) {
    next(err);
  }
});
