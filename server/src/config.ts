import 'dotenv/config';
import path from 'node:path';

const env = (key: string, fallback = '') => process.env[key]?.trim() || fallback;
const dataPath = (key: string, fallback: string) => path.resolve(process.cwd(), env(key, fallback));

export const config = {
  port: Number(env('PORT', '4000')),
  clientOrigin: env('CLIENT_ORIGIN', 'http://localhost:5173')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  snipesFile: dataPath('SNIPES_FILE', 'data/snipes.json'),

  reflector: {
    // Testnet crypto feed (base USD). Used for XLM/USD.
    contractId: env('REFLECTOR_CONTRACT_ID', 'CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63'),
    rpcUrl: env('SOROBAN_RPC_URL', 'https://soroban-testnet.stellar.org'),

    // The testnet FX feed has no PHP or TRY, so those come from Reflector's
    // mainnet FX feed. Read-only simulation: no account, no fees, no funds.
    fxContractId: env('REFLECTOR_FX_CONTRACT_ID', 'CBKGPWGKSKZF52CFHMTRR23TBWTPMRDIYZ4O2P5VS65BMHYH4DXMCJZC'),
    fxRpcUrl: env('REFLECTOR_FX_RPC_URL', 'https://mainnet.sorobanrpc.com'),

    cacheTtlMs: Number(env('RATES_CACHE_TTL_MS', '30000')),
    timeoutMs: Number(env('RATES_TIMEOUT_MS', '8000')),
    cacheFile: dataPath('RATES_CACHE_FILE', 'data/rates-cache.json'),
  },

  worker: {
    cron: env('WORKER_CRON', '* * * * *'),
    enabled: env('WORKER_ENABLED', 'true') !== 'false',
  },

  payout: {
    // auto: Fystack when its keys are set, otherwise the testnet treasury.
    provider: env('PAYOUT_PROVIDER', 'auto') as 'auto' | 'fystack' | 'stellar',
    horizonUrl: env('HORIZON_URL', 'https://horizon-testnet.stellar.org'),
    usdcIssuer: env('USDC_ISSUER', 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5'),
    // optional, otherwise generated + Friendbot-funded on first run
    treasurySecret: env('TREASURY_SECRET'),
    // where bank/QR payouts settle before the (sandboxed) local leg
    settlementAddress: env('SETTLEMENT_ADDRESS'),
    walletFile: dataPath('TREASURY_FILE', 'data/treasury.json'),
  },

  fystack: {
    apiKey: env('FYSTACK_API_KEY'),
    apiSecret: env('FYSTACK_API_SECRET'),
    workspaceId: env('FYSTACK_WORKSPACE_ID'),
    walletId: env('FYSTACK_WALLET_ID'),
    environment: env('FYSTACK_ENV', 'sandbox') as 'sandbox' | 'production',
    asset: env('FYSTACK_ASSET', 'USDC'),
    network: env('FYSTACK_NETWORK', 'STELLAR_TESTNET'),
    assetId: env('FYSTACK_ASSET_ID'),
  },
};

export const fystackConfigured = Boolean(
  config.fystack.apiKey && config.fystack.apiSecret && config.fystack.workspaceId && config.fystack.walletId,
);
