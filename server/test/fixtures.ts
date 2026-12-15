import type { Snipe } from '../src/types.js';

export const snipe = (over: Partial<Snipe> = {}): Snipe => ({
  id: 'snp_test',
  owner: 'GOWNER',
  kind: 'send',
  pair: 'USD/PHP',
  amount: 100,
  targetRate: 58.5,
  recipient: { kind: 'bank', bank: 'GCash', accountNumber: '09171234567', accountName: 'Maria Santos' },
  status: 'WATCHING',
  createdAt: '2026-12-01T00:00:00.000Z',
  idempotencyKey: 'key-1',
  ...over,
});

// a payment QR in the EMV format, with its checksum
import { crc16 } from '../src/services/qr.js';
const tlv = (tag: string, value: string) => `${tag}${String(value.length).padStart(2, '0')}${value}`;
export function emvQr(parts: [string, string][]) {
  const body = parts.map(([t, v]) => tlv(t, v)).join('') + '6304';
  return body + crc16(body);
}
export { tlv };
