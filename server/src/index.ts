import express, { type ErrorRequestHandler } from 'express';
import cors from 'cors';
import { config } from './config.js';
import { ensureStore } from './store.js';
import { authRouter } from './routes/auth.js';
import { healthRouter } from './routes/health.js';
import { ratesRouter } from './routes/rates.js';
import { receiptsRouter } from './routes/receipts.js';
import { snipesRouter } from './routes/snipes.js';
import { telegramRouter } from './routes/telegram.js';
import { startAlerts } from './services/alerts.js';
import { backfillHistory } from './services/history.js';
import { getRates } from './services/reflector.js';
import { startTelegram } from './services/telegram.js';
import { ensureTreasury } from './services/treasury.js';
import { startWorker } from './worker.js';

const app = express();

app.use(cors({ origin: config.clientOrigin }));
app.use(express.json({ limit: '32kb' }));

app.use('/api/auth', authRouter);
app.use('/api/health', healthRouter);
app.use('/api/rates', ratesRouter);
app.use('/api/receipts', receiptsRouter);
app.use('/api/snipes', snipesRouter);
app.use('/api/telegram', telegramRouter);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
};
app.use(onError);

await ensureStore();

app.listen(config.port, (err?: Error) => {
  // Express 5 hands listen errors to this callback. Bail out instead of starting
  // a second worker that would race the first one over snipes.json.
  if (err) {
    const inUse = (err as NodeJS.ErrnoException).code === 'EADDRINUSE';
    console.error(inUse ? `port ${config.port} is taken, is another server already running?` : err);
    process.exit(1);
  }
  console.log(`api listening on http://localhost:${config.port}`);

  getRates()
    .then((s) => console.log(`[reflector] warm: ${s.rates.map((r) => `${r.pair}=${r.value.toFixed(4)} (${r.source})`).join(', ')}`))
    .catch((err) => console.warn('[reflector] warmup failed:', err.message));
  void backfillHistory();

  // the treasury doubles as the bank/QR settlement account, so set it up either way
  ensureTreasury().catch((err) => console.warn('[treasury] setup failed, will retry on first payout:', err.message));

  startAlerts();
  startTelegram().catch((err) => console.warn('[telegram] stopped:', err.message));

  startWorker().catch((err) => console.error('[worker] failed to start:', err));
});
