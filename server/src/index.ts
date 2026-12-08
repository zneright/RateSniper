import express, { type ErrorRequestHandler } from 'express';
import cors from 'cors';
import { config } from './config.js';
import { ensureStore } from './store.js';
import { healthRouter } from './routes/health.js';

const app = express();

app.use(cors({ origin: config.clientOrigin }));
app.use(express.json({ limit: '32kb' }));

app.use('/api/health', healthRouter);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
};
app.use(onError);

await ensureStore();

app.listen(config.port, () => {
  console.log(`api listening on http://localhost:${config.port}`);
});
