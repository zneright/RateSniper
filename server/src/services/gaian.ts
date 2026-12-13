import { createHmac, randomUUID } from 'node:crypto';
import { config } from '../config.js';
import type { Pair } from '../types.js';
import { QrError, readQr, type QrPayee } from './qr.js';

// Gaian turns USDC on Stellar into a local payout. Their production moves real money,
// so the address is fixed to the sandbox and can't be configured.
export const GAIAN_URL = 'https://sandbox.gaian.network';
export const STELLAR_CHAIN = 148;

export interface GaianReply {
  ok: boolean;
  status: number; // 0 when nobody answered
  data?: any;
  code?: string;
  message: string;
}

export async function gaian(method: 'GET' | 'POST', path: string, payload?: Record<string, unknown>): Promise<GaianReply> {
  const { apiKey, apiSecret } = config.gaian;
  // signed and sent with the keys in order, or the signature doesn't match
  const body = payload ? JSON.stringify(Object.fromEntries(Object.entries(payload).sort(([a], [b]) => (a < b ? -1 : 1)))) : '';
  const timestamp = String(Math.floor(Date.now() / 1000));
  // base64url that keeps its "=" padding, which Node's own base64url drops
  const signature = createHmac('sha256', apiSecret)
    .update(apiKey + method + path + body + timestamp)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  try {
    const res = await fetch(GAIAN_URL + path, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        'X-Gaian-Key': apiKey,
        'X-Gaian-Signature': signature,
        'X-Gaian-Timestamp': timestamp,
        'X-Request-ID': randomUUID(),
      },
      body: body || undefined,
      signal: AbortSignal.timeout(20_000),
    });
    const json = (await res.json().catch(() => null)) as any;
    return {
      ok: res.ok && json?.data !== undefined,
      status: res.status,
      data: json?.data,
      code: json?.error?.code,
      message: String(json?.error?.message ?? json?.message ?? `HTTP ${res.status}`).slice(0, 200),
    };
  } catch (err) {
    return { ok: false, status: 0, message: err instanceof Error ? err.message : String(err) };
  }
}

// A clear no. Anything else (no answer, rate limit, their server error) is worth asking again.
export const refusedBy = (r: GaianReply) => !r.ok && [400, 402, 403, 404, 422].includes(r.status);

// Reads the code here first, then asks Gaian if they can pay it. If Gaian is down the
// code still counts: it passed its own checksum.
export async function checkQr(text: string, pair: Pair): Promise<QrPayee> {
  const qr = readQr(text, pair);
  const r = await gaian('POST', '/api/v2/parseQr', { qrString: text.trim(), ...(config.gaian.userId && { userId: config.gaian.userId }) });
  if (r.data?.isValid === false || /^QR_/.test(r.code ?? '')) throw new QrError("Our payout partner can't pay this QR code");
  // QR Ph carries the real account and name. Elsewhere the code may only hold a reference,
  // and Gaian looks up who is behind it.
  if (!r.ok || pair === 'USD/PHP') return qr;
  const told = (v: unknown, or: string) => (typeof v === 'string' && v.trim().length >= 2 && v.trim() !== 'UNKNOWN' ? v.trim().slice(0, 80) : or);
  return { ...qr, name: told(r.data.beneficiaryName, qr.name), account: told(r.data.accountNumber, qr.account) };
}
