// What can our Gaian key do in the sandbox? Every country we pay, from Stellar testnet.
// Only ever talks to the sandbox, and never signs or sends a payment.
// Usage: npm run gaian:info [-- --user <id>] [-- --qr "<QR text>" --country BR]
import { parseArgs } from 'node:util';
import { Keypair, Networks, Transaction, TransactionBuilder } from '@stellar/stellar-sdk';
import { config } from '../src/config.js';
import { gaian, GAIAN_URL, STELLAR_CHAIN, type GaianReply } from '../src/services/gaian.js';
import { crc16, readQr } from '../src/services/qr.js';
import type { Pair } from '../src/types.js';

if (!config.gaian.apiKey || !config.gaian.apiSecret) {
  console.error('Set GAIAN_API_KEY and GAIAN_API_SECRET in server/.env first (https://client-admin.gaian.network)');
  process.exit(1);
}
const { values: args } = parseArgs({ options: { user: { type: 'string' }, qr: { type: 'string' }, country: { type: 'string' } } });

const show = (name: string, r: GaianReply, detail?: string) =>
  console.log(`${r.ok ? 'yes' : 'NO '}  ${name}: HTTP ${r.status}  ${r.ok ? (detail ?? '') : `${r.code ?? ''} ${r.message}`}`);

// Made-up codes for receiving any amount, one per country
const f = (id: string, v: string) => id + String(v.length).padStart(2, '0') + v;
function sample(country: string, currency: string, account: string, name: string, city: string) {
  const body = f('00', '01') + f('01', '11') + account + f('52', '0000') + f('53', currency) + f('58', country) + f('59', name) + f('60', city) + '6304';
  return body + crc16(body);
}
const COUNTRIES: Array<{ code: string; pair: Pair; amount: number; qr: string }> = [
  { code: 'PH', pair: 'USD/PHP', amount: 500, qr: sample('PH', '608', f('27', f('00', 'com.p2pqrpay') + f('01', 'GXCHPHM2XXX') + f('02', '99964403') + f('04', '09170000000')), 'MARIA CRUZ', 'MANILA') },
  { code: 'BR', pair: 'USD/BRL', amount: 50, qr: sample('BR', '986', f('26', f('00', 'br.gov.bcb.pix') + f('01', 'maria.silva@example.com')), 'MARIA SILVA', 'SAO PAULO') },
  { code: 'AR', pair: 'USD/ARS', amount: 15_000, qr: sample('AR', '032', f('50', f('00', '27123456784')) + f('51', f('00', '0000003100012345678907')), 'MARIA GOMEZ', 'BUENOS AIRES') },
  { code: 'PE', pair: 'USD/PEN', amount: 40, qr: sample('PE', '604', f('39', '3f7a6c0b1d2e4f5a8b9c0d1e2f3a4b5c'), 'MARIA QUISPE', 'LIMA') },
  { code: 'CO', pair: 'USD/COP', amount: 40_000, qr: sample('CO', '170', f('26', f('00', 'CO.COM.RBM.LLA') + f('04', '@MARIA123')), 'MARIA LOPEZ', 'BOGOTA') },
];
if (args.qr) {
  const own = COUNTRIES.find((c) => c.code === (args.country ?? 'PH').toUpperCase());
  if (!own) {
    console.error(`--country must be one of ${COUNTRIES.map((c) => c.code).join(', ')}`);
    process.exit(1);
  }
  own.qr = args.qr;
}

console.log(`Gaian sandbox (${GAIAN_URL})\n`);

const rates = await gaian('GET', '/api/v2/exchange-rate');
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
for (const c of COUNTRIES) {
  if (!list.some((r) => r.country === c.code)) console.log(`NO   no rate for ${c.code}`);
  const parsed = await gaian('POST', '/api/v2/parseQr', { qrString: c.qr, ...(config.gaian.userId && { userId: config.gaian.userId }) });
  let ours: string;
  try {
    const to = readQr(c.qr, c.pair);
    ours = `${to.name}, ${to.bank} ${to.account}`;
  } catch (err) {
    ours = `we can't read it: ${(err as Error).message}`;
  }
  show(`reads a ${c.code} code`, parsed, `${ours} (Gaian says ${parsed.data?.beneficiaryName}, ${parsed.data?.accountNumber})`);
}

let userId = args.user || config.gaian.userId;
if (!userId) {
  const made = await gaian('POST', '/api/v2/users');
  userId = made.data?.userId;
  show('test user', made, `${userId} (approve it, then set GAIAN_USER_ID)`);
}

if (userId) {
  const markets = await gaian('GET', `/api/v2/users/${encodeURIComponent(userId)}/markets`);
  show('markets', markets, Object.entries(markets.data?.markets ?? {}).map(([c, m]: any) => `${c} ${m.status}`).join(', '));

  if (COUNTRIES.some((c) => markets.data?.markets?.[c.code]?.status !== 'APPROVED')) {
    const link = await gaian('POST', `/api/v2/users/${encodeURIComponent(userId)}/kyc-url`);
    console.log(`\nThis test user still needs its ID check. Open this, choose the "Approved" test result and use a sample document:\n${link.data?.url ?? link.message}\n`);
  }

  // Gaian builds the payment against the payer's account, so it has to exist
  const payer = Keypair.random().publicKey();
  const funded = await fetch(`https://friendbot.stellar.org?addr=${payer}`).then((r) => r.ok, () => false);
  if (!funded) console.log('Friendbot is down, so the Stellar answers below may be wrong');

  for (const [i, { code: name, qr: qrString, amount }] of COUNTRIES.entries()) {
    // the sandbox takes 4 orders a minute from one user
    if (i === 4) await new Promise((r) => setTimeout(r, 61_000));
    const quote = await gaian('POST', '/api/v2/quote', { qrString, amount, chainId: STELLAR_CHAIN, settlementCurrency: 'USDC', userId, fromAddress: payer });
    show(`quote, ${name}`, quote, `${quote.data?.settlementAmount} USDC for ${quote.data?.fiatAmount} ${quote.data?.fiatCurrency}`);
    if (!quote.ok) continue;

    const order = await gaian('POST', '/api/v2/orders', { quoteId: quote.data.quoteId, sourceAsset: 'XLM' });
    show(`order, ${name}`, order, `memo ${order.data?.memo}, at most ${order.data?.sendMax} XLM`);
    if (!order.data?.encodedTransaction) continue;
    const tx = TransactionBuilder.fromXDR(order.data.encodedTransaction, Networks.TESTNET) as Transaction;
    const op = tx.operations[0] as { destAsset?: { issuer?: string } };
    const onTestnet = op.destAsset?.issuer === config.payout.usdcIssuer;
    console.log(`${onTestnet ? 'yes' : 'NO '}  settles in testnet USDC${onTestnet ? '' : `: wants issuer ${op.destAsset?.issuer}, so don't pay it`}`);
  }
}
