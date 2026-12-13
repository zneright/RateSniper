import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { config } from './config.js';
import type { Recipient, Snipe } from './types.js';

// With DATA_KEY set, a recipient's name, account number and QR code are encrypted before they're
// stored, so a leaked database doesn't say who gets paid.

const key = config.dataKey ? createHash('sha256').update(`recipients:${config.dataKey}`).digest() : null;
export const sealing = key !== null;

type Sealed = { kind: 'bank'; sealed: string };
const isSealed = (r: unknown): r is Sealed => typeof (r as Sealed | undefined)?.sealed === 'string';

// tied to the snipe's id, so one row's recipient can't be pasted into another
export function seal(text: string, id: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key!, iv);
  c.setAAD(Buffer.from(id));
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url');
}

export function unseal(sealed: string, id: string): string {
  if (!key) throw new Error('DATA_KEY is missing, so stored recipients cannot be read');
  const raw = Buffer.from(sealed, 'base64url');
  const d = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12), { authTagLength: 16 });
  d.setAAD(Buffer.from(id));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
}

export const needsSealing = (stored: Snipe) => sealing && stored.recipient.kind === 'bank' && !isSealed(stored.recipient);

export function toStored(s: Snipe): Snipe {
  if (!needsSealing(s)) return s;
  return { ...s, recipient: { kind: 'bank', sealed: seal(JSON.stringify(s.recipient), s.id) } as unknown as Recipient };
}

export function fromStored(s: Snipe): Snipe {
  return isSealed(s.recipient) ? { ...s, recipient: JSON.parse(unseal(s.recipient.sealed, s.id)) as Recipient } : s;
}
