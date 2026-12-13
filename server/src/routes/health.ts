import { Router } from 'express';
import { vaultAddress } from '../services/deposit.js';
import { escrowContract } from '../services/escrow.js';
import { relayAddress } from '../services/passkey.js';
import { payoutInfo } from '../services/payout.js';
import { config } from '../config.js';
import { storageKind } from '../db.js';
import { listSnipes } from '../store.js';
import { workerState } from '../worker.js';

const startedAt = new Date();

export const healthRouter = Router();

healthRouter.get('/', async (_req, res, next) => {
  try {
    const snipes = await listSnipes();
    const vault = await vaultAddress().catch(() => null);
    res.json({
      ok: true,
      network: 'testnet',
      demo: config.demo,
      storage: storageKind,
      startedAt: startedAt.toISOString(),
      uptimeSec: Math.round(process.uptime()),
      snipes: {
        total: snipes.length,
        watching: snipes.filter((s) => s.status === 'WATCHING').length,
      },
      // the text can name internal hosts, so it stays in the server log
      worker: { ...workerState, lastError: workerState.lastError && 'see the server log' },
      payout: { ...(await payoutInfo()), vault, escrow: vault && (await escrowContract(vault)), operator: await relayAddress().catch(() => null) },
    });
  } catch (err) {
    next(err);
  }
});
