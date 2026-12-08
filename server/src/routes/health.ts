import { Router } from 'express';
import { listSnipes } from '../store.js';

const startedAt = new Date();

export const healthRouter = Router();

healthRouter.get('/', async (_req, res) => {
  const snipes = await listSnipes();
  res.json({
    ok: true,
    network: 'testnet',
    startedAt: startedAt.toISOString(),
    uptimeSec: Math.round(process.uptime()),
    snipes: {
      total: snipes.length,
      watching: snipes.filter((s) => s.status === 'WATCHING').length,
    },
  });
});
