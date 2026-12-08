// Read-only look at a Fystack workspace: which networks/assets exist (Stellar in
// particular) and which wallets the API key can see. Only GET requests.
// Usage: npm run fystack:info
import 'dotenv/config';
import { computeHMAC } from '@fystack/sdk';

const key = process.env.FYSTACK_API_KEY?.trim();
const secret = process.env.FYSTACK_API_SECRET?.trim();
const workspaceId = process.env.FYSTACK_WORKSPACE_ID?.trim();

if (!key || !secret) {
  console.error('Set FYSTACK_API_KEY and FYSTACK_API_SECRET in server/.env first');
  process.exit(1);
}

const BASES = {
  production: 'https://api.fystack.io/api/v1',
  sandbox: 'https://api.enterprise-sandbox.fystack.io/api/v1',
};

async function get(base: string, path: string) {
  const url = `${base}${path}`;
  const timestamp = String(Math.floor(Date.now() / 1000));
  const sign = btoa(
    await computeHMAC(secret!, { method: 'GET', path: new URL(url).pathname, timestamp, body: '' }),
  );
  const res = await fetch(url, {
    headers: { 'ACCESS-API-KEY': key!, 'ACCESS-TIMESTAMP': timestamp, 'ACCESS-SIGN': sign },
  });
  const body = await res.json().catch(() => null);
  return { status: res.status, body };
}

const asList = (body: any): any[] => {
  const d = body?.data ?? body;
  if (Array.isArray(d)) return d;
  for (const k of ['items', 'networks', 'assets', 'wallets', 'data']) if (Array.isArray(d?.[k])) return d[k];
  return [];
};

const isStellar = (x: unknown) => /stellar|xlm/i.test(JSON.stringify(x));

for (const [env, base] of Object.entries(BASES)) {
  console.log(`\n===== ${env} (${base})`);

  const networks = await get(base, '/networks');
  const nl = asList(networks.body);
  console.log(`networks: HTTP ${networks.status}, ${nl.length} total`);
  if (networks.status !== 200) console.log('  ', JSON.stringify(networks.body)?.slice(0, 200));
  for (const n of nl.filter(isStellar)) console.log('  STELLAR NETWORK:', JSON.stringify(n, null, 2));
  if (nl.length) {
    console.log('  testnets offered:', nl.filter((n) => n.is_testnet).map((n) => n.internal_code ?? n.name).join(', ') || 'none');
  }

  const assets = await get(base, '/assets');
  const al = asList(assets.body);
  console.log(`assets: HTTP ${assets.status}, ${al.length} total`);
  if (assets.status !== 200) console.log('  ', JSON.stringify(assets.body)?.slice(0, 200));
  for (const a of al.filter(isStellar)) console.log('  STELLAR ASSET:', JSON.stringify(a, null, 2));

  if (workspaceId) {
    const wallets = await get(base, `/workspaces/${workspaceId}/wallets`);
    const wl = asList(wallets.body);
    console.log(`wallets: HTTP ${wallets.status}, ${wl.length} visible`);
    if (wallets.status !== 200) console.log('  ', JSON.stringify(wallets.body)?.slice(0, 200));
    for (const w of wl) console.log(`  wallet ${w.id ?? w.wallet_id}  name=${w.name}  type=${w.wallet_type ?? ''}  status=${w.status ?? ''}`);
  }
}

// Wallet detail on the environment the app actually uses.
const walletId = process.env.FYSTACK_WALLET_ID?.trim();
const env = (process.env.FYSTACK_ENV?.trim() || 'sandbox') as keyof typeof BASES;
if (walletId && BASES[env]) {
  const base = BASES[env];
  console.log(`\n===== wallet ${walletId} on ${env}`);

  const assets = await get(base, `/wallets/${walletId}/assets`);
  console.log(`wallet assets: HTTP ${assets.status}`);
  for (const a of asList(assets.body)) {
    const sym = a.asset?.symbol ?? a.symbol;
    const net = a.asset?.network?.internal_code ?? a.network?.internal_code ?? '';
    console.log(`  ${sym} ${net}  balance=${a.balance ?? a.amount ?? '?'}  asset_id=${a.asset_id ?? a.asset?.id ?? a.id}`);
  }
  if (assets.status !== 200) console.log('  ', JSON.stringify(assets.body)?.slice(0, 200));

  const stellarAssets = asList((await get(base, '/assets')).body).filter(
    (a) => a.address_type === 'stellar' && a.network?.is_testnet === (env === 'sandbox'),
  );
  for (const a of stellarAssets) {
    // the signature only covers the path, so two calls in the same second look like a replay
    await new Promise((r) => setTimeout(r, 1100));
    const addr = await get(base, `/wallets/${walletId}/deposit-address?asset_id=${a.id}`);
    const d = addr.body?.data ?? addr.body;
    console.log(`deposit address for ${a.symbol}: HTTP ${addr.status}  ${d?.address ?? JSON.stringify(addr.body)?.slice(0, 160)}`);
  }
}
