import type { Pair } from '../types.js';

// Reads the text inside a payment QR code. Every country here uses the EMV format:
// two digits of tag, two of length, then the value.

export interface QrPayee {
  bank: string;
  account: string;
  name: string;
  city?: string;
}

// enough to recognise an account by: its end, or the start of an email (Pix keys)
export const maskAccount = (a: string) => (a.indexOf('@') > 0 ? `${a.slice(0, 2)}••@` : `••${a.slice(-4)}`);

export class QrError extends Error {}

type Fields = Map<string, string>;

// CRC-16/CCITT, the checksum every payment QR ends with
export function crc16(s: string) {
  let crc = 0xffff;
  for (const c of Buffer.from(s)) {
    crc ^= c << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

const NOT_A_QR = "That doesn't look like a payment QR code";
const ONE_PAYMENT = 'This QR code is for one payment only. Use the one for receiving any amount.';
const NO_PAYEE = "This QR code doesn't say who it pays";

function fields(s: string): Fields {
  const out: Fields = new Map();
  for (let i = 0; i < s.length; ) {
    const head = s.slice(i, i + 4);
    const len = Number(head.slice(2));
    const value = s.slice(i + 4, i + 4 + len);
    if (!/^\d{4}$/.test(head) || value.length !== len) throw new QrError(NOT_A_QR);
    out.set(head.slice(0, 2), value);
    i += 4 + len;
  }
  return out;
}

function nested(s: string): Fields {
  try {
    return fields(s);
  } catch {
    return new Map();
  }
}

// tags 02 to 51 hold the accounts, one per payment network
const accounts = (f: Fields) => [...f].filter(([tag]) => tag >= '02' && tag <= '51').map(([, value]) => value);

// the last thing in an account block that isn't the network's own name
function anyAccount(f: Fields) {
  for (const block of accounts(f)) {
    const parts = [...nested(block)].filter(([tag]) => tag !== '00').map(([, value]) => value);
    const found = parts.at(-1) ?? block;
    if (found.length >= 4) return found;
  }
  return '';
}

const PH_BANKS: Record<string, string> = {
  GXCHPHM2XXX: 'GCash',
  PAPHPHM1XXX: 'Maya',
  BNORPHMMXXX: 'BDO',
  BOPIPHMMXXX: 'BPI',
  UBPHPHMMXXX: 'UnionBank',
};

interface Country {
  code: string;
  currency: string; // ISO 4217 number, as the code carries it
  payee: (f: Fields, text: string) => { bank: string; account: string };
}

const COUNTRIES: Partial<Record<Pair, Country>> = {
  'USD/PHP': {
    code: 'PH',
    currency: '608',
    payee: (f) => {
      // 27 is a person's account, 28 a shop's
      const a = nested(f.get('27') ?? f.get('28') ?? '');
      if (!/^(com\.p2pqrpay|ph\.ppmi\.p2m)$/.test(a.get('00') ?? '')) throw new QrError(NO_PAYEE);
      return { bank: PH_BANKS[a.get('01') ?? ''] ?? 'QR Ph', account: a.get('04') ?? a.get('05') ?? a.get('03') ?? '' };
    },
  },
  'USD/BRL': {
    code: 'BR',
    currency: '986',
    payee: (f) => {
      const pix = accounts(f).map(nested).find((a) => a.get('00')?.toLowerCase() === 'br.gov.bcb.pix');
      // 25 is a link to a single charge instead of the person's own key
      if (pix?.has('25')) throw new QrError(ONE_PAYMENT);
      return { bank: 'Pix', account: pix?.get('01') ?? '' };
    },
  },
  'USD/ARS': {
    code: 'AR',
    currency: '032',
    payee: (f, text) => ({ bank: /mercadopago|mercadolibre/i.test(text) ? 'Mercado Pago' : 'QR Argentina', account: nested(f.get('51') ?? '').get('00') ?? nested(f.get('50') ?? '').get('00') ?? anyAccount(f) }),
  },
  'USD/PEN': {
    code: 'PE',
    currency: '604',
    payee: (f, text) => ({ bank: /yape/i.test(text) ? 'Yape' : /plin/i.test(text) ? 'Plin' : 'QR Peru', account: anyAccount(f) }),
  },
  'USD/COP': {
    code: 'CO',
    currency: '170',
    payee: (f) => ({ bank: 'QR Colombia', account: anyAccount(f) }),
  },
};

export const PAYABLE = Object.keys(COUNTRIES) as Pair[];
export const countryCode = (pair: Pair) => COUNTRIES[pair]?.code;

export function readQr(text: string, pair: Pair): QrPayee {
  const country = COUNTRIES[pair];
  if (!country) throw new QrError("QR codes can't be paid in this country yet");
  const qr = text.trim();
  if (!qr.startsWith('000201') || qr.length < 40) throw new QrError(NOT_A_QR);
  const f = fields(qr);
  if (qr.slice(-8, -4) !== '6304' || crc16(qr.slice(0, -4)) !== qr.slice(-4).toUpperCase()) {
    throw new QrError('Part of this QR code is missing or changed. Copy it again.');
  }
  if (f.get('58') !== country.code || f.get('53') !== country.currency) throw new QrError("This QR code isn't from the country you picked");
  // a one-time code or a fixed bill can't wait for a rate
  if (f.get('01') === '12' || f.has('54')) throw new QrError(ONE_PAYMENT);

  const { bank, account } = country.payee(f, qr);
  const name = f.get('59')?.trim() ?? '';
  if (account.length < 4 || !name) throw new QrError(NO_PAYEE);
  return { bank, account: account.slice(0, 80), name: name.slice(0, 80), city: f.get('60')?.trim() };
}
