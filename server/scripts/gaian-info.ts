// What can our Gaian key do in the sandbox? Pesos, QR Ph and Stellar testnet.
// Only ever talks to the sandbox, and never signs or sends a payment.
// Usage: npm run gaian:info [-- --user <id>] [-- --qr "<QR Ph text>"]
import 'dotenv/config';
import { createHmac, randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { Keypair, Networks, Transaction, TransactionBuilder } from '@stellar/stellar-sdk';

const BASE = 'https://sandbox.gaian.network';
const STELLAR = 148;
const TESTNET_USDC = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
const VIETQR = '00020101021238600010A00000072701300006970407011697040000000000180208QRIBFTTA53037045802VN63047A5B';

const key = process.env.GAIAN_API_KEY?.trim();
const secret = process.env.GAIAN_API_SECRET?.trim();
if (!key || !secret) {
  console.error('Set GAIAN_API_KEY and GAIAN_API_SECRET in server/.env first (https://client-admin.gaian.network)');
  process.exit(1);
}
const { values: args } = parseArgs({ options: { user: { type: 'string' }, qr: { type: 'string' } } });

async function call(method: 'GET' | 'POST', path: string, payload?: Record<string, unknown>, query = '') {
  // signed and sent with the keys in order, or the signature doesn't match
  const body = payload ? JSON.stringify(Object.fromEntries(Object.entries(payload).sort(([a], [b]) => (a < b ? -1 : 1)))) : '';
  const timestamp = String(Math.floor(Date.now() / 1000));
  // base64url that keeps its "=" padding, which Node's own base64url drops
  const signature = createHmac('sha256', secret!)
    .update(key + method + path + query + body + timestamp)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  try {
    const res = await fetch(`${BASE}${path}${query && `?${query}`}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        'X-Gaian-Key': key!,
        'X-Gaian-Signature': signature,
        'X-Gaian-Timestamp': timestamp,
        'X-Request-ID': randomUUID(),
      },
      body: body || undefined,
      signal: AbortSignal.timeout(30_000),
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      // an HTML error page
    }
    return { ok: res.ok, status: res.status, data: json?.data, text };
  } catch (err) {
    return { ok: false, status: 0, data: undefined as any, text: err instanceof Error ? err.message : String(err) };
  }
}

const show = (name: string, r: { ok: boolean; status: number; text: string }, detail?: string) =>
  console.log(`${r.ok ? 'yes' : 'NO '}  ${name}: HTTP ${r.status}  ${r.ok && detail ? detail : r.text.slice(0, 300)}`);

// the checksum every payment QR ends with (CRC-16/CCITT)
function crc16(s: string) {
  let crc = 0xffff;
  for (const c of Buffer.from(s)) {
    crc ^= c << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

// A person-to-person QR Ph code for a made-up GCash account
function sampleQrPh() {
  const f = (id: string, v: string) => id + String(v.length).padStart(2, '0') + v;
  const account = f('00', 'com.p2pqrpay') + f('01', 'GXCHPHM2XXX') + f('02', '99964403') + f('04', '09170000000');
  const body =
    f('00', '01') + f('01', '11') + f('27', account) + f('52', '6016') + f('53', '608') + f('58', 'PH') + f('59', 'MARIA CRUZ') + f('60', 'MANILA') + '6304';
  return body + crc16(body);
}

console.log(`Gaian sandbox (${BASE})\n`);

const rates = await call('GET', '/api/v2/exchange-rate');
const list: any[] = rates.data?.rates ?? [];
show('key works', rates, list.map((r) => `${r.country} ${r.exchangeRate} ${r.fiatCurrency}`).join(', ') || 'but no rates came back');
// an unknown key gets a 500 here, not a 401
if ([0, 401, 403, 500].includes(rates.status)) {
  console.log(
    rates.status
      ? '\nThe sandbox doesn\'t accept this key. Check both values were copied whole, then ask Gaian for a sandbox key.'
      : '\nCouldn\'t reach the sandbox. Try again in a minute.',
  );
  process.exit(1);
}
console.log(`${list.some((r) => r.country === 'PH') ? 'yes' : 'NO '}  peso rate`);

const qrPh = args.qr ?? sampleQrPh();
const parsed = await call('POST', '/api/v2/parseQr', { qrString: qrPh });
show('reads a QR Ph code', parsed, JSON.stringify(parsed.data)?.slice(0, 300));

let userId = args.user;
if (!userId) {
  const made = await call('POST', '/api/v2/users');
  userId = made.data?.userId;
  show('test user', made, `${userId} (reuse it with --user)`);
}

if (userId) {
  const markets = await call('GET', `/api/v2/users/${encodeURIComponent(userId)}/markets`);
  show('markets', markets, Object.entries(markets.data?.markets ?? {}).map(([c, m]: any) => `${c} ${m.status}`).join(', '));

  // Gaian builds the payment against the payer's account, so it has to exist
  const payer = Keypair.random().publicKey();
  const funded = await fetch(`https://friendbot.stellar.org?addr=${payer}`).then((r) => r.ok, () => false);
  if (!funded) console.log('Friendbot is down, so the Stellar answers below may be wrong');

  for (const [name, qrString, amount] of [
    ['pesos paid from Stellar', qrPh, 500],
    ['dong paid from Stellar', VIETQR, 250_000],
  ] as const) {
    const quote = await call('POST', '/api/v2/quote', { qrString, amount, chainId: STELLAR, settlementCurrency: 'USDC', userId, fromAddress: payer });
    show(`quote, ${name}`, quote, `${quote.data?.settlementAmount} USDC for ${quote.data?.fiatAmount} ${quote.data?.fiatCurrency}`);
    if (!quote.ok) continue;

    const order = await call('POST', '/api/v2/orders', { quoteId: quote.data.quoteId, sourceAsset: 'XLM' });
    show(`order, ${name}`, order, `memo ${order.data?.memo}, at most ${order.data?.sendMax} XLM`);
    if (!order.data?.encodedTransaction) continue;
    const tx = TransactionBuilder.fromXDR(order.data.encodedTransaction, Networks.TESTNET) as Transaction;
    const op = tx.operations[0] as { destAsset?: { issuer?: string } };
    const onTestnet = op.destAsset?.issuer === TESTNET_USDC;
    console.log(`${onTestnet ? 'yes' : 'NO '}  settles in testnet USDC${onTestnet ? '' : `: wants issuer ${op.destAsset?.issuer}, so don't pay it`}`);
  }
}
