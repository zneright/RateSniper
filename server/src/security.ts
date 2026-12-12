import type { ErrorRequestHandler, RequestHandler } from 'express';

// Small fixed-window limiter, in memory. One server instance, so that's enough.
export function rateLimit(name: string, max: number, windowMs: number): RequestHandler {
  const hits = new Map<string, { n: number; reset: number }>();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
  }, windowMs).unref();
  return (req, res, next) => {
    const key = req.ip ?? 'unknown';
    const now = Date.now();
    const cur = hits.get(key);
    const entry = cur && cur.reset > now ? cur : { n: 0, reset: now + windowMs };
    entry.n++;
    hits.set(key, entry);
    if (entry.n > max) {
      res.setHeader('Retry-After', Math.ceil((entry.reset - now) / 1000));
      return void res.status(429).json({ error: `Too many ${name} requests. Try again in a few minutes.` });
    }
    next();
  };
}

// writes only; reads (rates, history, receipts) stay unlimited for the chart and polling
export const writeLimit = (inner: RequestHandler): RequestHandler => (req, res, next) =>
  req.method === 'GET' || req.method === 'OPTIONS' ? next() : inner(req, res, next);

export const securityHeaders: RequestHandler = (_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  next();
};

// bad JSON or an oversized body is the caller's mistake, not a server error
export const bodyErrors: ErrorRequestHandler = (err, _req, res, next) => {
  const type = (err as { type?: string }).type;
  if (type === 'entity.parse.failed') return void res.status(400).json({ error: 'Body must be valid JSON' });
  if (type === 'entity.too.large') return void res.status(413).json({ error: 'Request body is too large' });
  next(err);
};
