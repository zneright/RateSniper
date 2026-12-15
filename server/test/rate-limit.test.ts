import './env.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { rateLimit } from '../src/security.js';

function call(handler: ReturnType<typeof rateLimit>, ip: string) {
  let status = 200;
  let passed = false;
  const res = { setHeader() {}, status(n: number) { status = n; return res; }, json() { return res; } } as unknown as Response;
  handler({ ip, get: () => undefined } as unknown as Request, res, () => { passed = true; });
  return passed ? 200 : status;
}

test('blocks a caller after too many requests, and only that caller', () => {
  const limit = rateLimit('login', 2, 60_000);
  assert.deepEqual([call(limit, '1.1.1.1'), call(limit, '1.1.1.1'), call(limit, '1.1.1.1')], [200, 200, 429]);
  assert.equal(call(limit, '2.2.2.2'), 200);
});
