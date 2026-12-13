// Reads the text inside a QR Ph code (GCash, Maya, any InstaPay bank).
// It's the EMV format: two digits of tag, two of length, then the value.

export interface QrPh {
  bank: string;
  account: string;
  name: string;
  city?: string;
}

export class QrError extends Error {}

const BANKS: Record<string, string> = {
  GXCHPHM2XXX: 'GCash',
  PAPHPHM1XXX: 'Maya',
  BNORPHMMXXX: 'BDO',
  BOPIPHMMXXX: 'BPI',
  UBPHPHMMXXX: 'UnionBank',
};

// CRC-16/CCITT, the checksum every payment QR ends with
export function crc16(s: string) {
  let crc = 0xffff;
  for (const c of Buffer.from(s)) {
    crc ^= c << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function fields(s: string): Map<string, string> {
  const out = new Map<string, string>();
  for (let i = 0; i < s.length; ) {
    const head = s.slice(i, i + 4);
    const len = Number(head.slice(2));
    const value = s.slice(i + 4, i + 4 + len);
    if (!/^\d{4}$/.test(head) || value.length !== len) throw new QrError("That doesn't look like a payment QR code");
    out.set(head.slice(0, 2), value);
    i += 4 + len;
  }
  return out;
}

export function readQrPh(text: string): QrPh {
  const qr = text.trim();
  if (!qr.startsWith('000201') || qr.length < 40) throw new QrError("That doesn't look like a payment QR code");
  const f = fields(qr);
  if (qr.slice(-8, -4) !== '6304' || crc16(qr.slice(0, -4)) !== qr.slice(-4).toUpperCase()) {
    throw new QrError('Part of this QR code is missing or changed. Copy it again.');
  }
  if (f.get('58') !== 'PH' || f.get('53') !== '608') throw new QrError('This QR code is not from the Philippines');
  // a one-time code or a fixed bill can't wait for a rate
  if (f.get('01') === '12' || f.has('54')) throw new QrError('This QR code is for one payment only. Use the one for receiving any amount.');

  // 27 is a person's account, 28 a shop's
  const account = f.get('27') ?? f.get('28');
  const a = account ? fields(account) : undefined;
  if (!a || !/^(com\.p2pqrpay|ph\.ppmi\.p2m)$/.test(a.get('00') ?? '')) throw new QrError('This is not a QR Ph code');
  const number = a.get('04') ?? a.get('05') ?? a.get('03') ?? '';
  const name = f.get('59')?.trim() ?? '';
  if (number.length < 4 || !name) throw new QrError("This QR code doesn't say who it pays");
  return { bank: BANKS[a.get('01') ?? ''] ?? 'QR Ph', account: number.slice(0, 34), name: name.slice(0, 80), city: f.get('60')?.trim() };
}
