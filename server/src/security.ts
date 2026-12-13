import type { ErrorRequestHandler, Request, RequestHandler } from 'express';

// On Render every request comes through Cloudflare, and req.ip is one of its ever-changing
// edge addresses. Cloudflare sets this header itself, so a caller can't fake it there.
// Anywhere else it could be made up, so it's ignored.
const behindCloudflare = Boolean(process.env.RENDER);
const callerIp = (req: Request) => (behindCloudflare && req.get('cf-connecting-ip')) || req.ip || 'unknown';

// Small fixed-window limiter, in memory. One server instance, so that's enough.
// Returns the seconds to wait, or 0 if the call is within the limit.
function limiter(max: number, windowMs: number): (key: string) => number {
  const hits = new Map<string, { n: number; reset: number }>();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
  }, windowMs).unref();
  return (key) => {
    const now = Date.now();
    const cur = hits.get(key);
    const entry = cur && cur.reset > now ? cur : { n: 0, reset: now + windowMs };
    entry.n++;
    hits.set(key, entry);
    return entry.n > max ? Math.ceil((entry.reset - now) / 1000) : 0;
  };
}

export function rateLimit(name: string, max: number, windowMs: number): RequestHandler {
  const take = limiter(max, windowMs);
  return (req, res, next) => {
    const wait = take(callerIp(req));
    if (!wait) return next();
    res.setHeader('Retry-After', wait);
    res.status(429).json({ error: `Too many ${name} requests. Try again in a few minutes.` });
  };
}

// writes only; reads have their own, much higher limit for the chart and polling
export const writeLimit = (inner: RequestHandler): RequestHandler => (req, res, next) =>
  req.method === 'GET' || req.method === 'OPTIONS' ? next() : inner(req, res, next);

export const securityHeaders: RequestHandler = (_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  if (process.env.RENDER) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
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
