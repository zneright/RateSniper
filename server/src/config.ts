import 'dotenv/config';
import path from 'node:path';

// a login page on someone's own computer has no business with the live server
const origins = (list: string[]) => (process.env.RENDER ? list.filter((o) => !/^https?:\/\/(localhost|127\.)/.test(o)) : list);
const env = (key: string, fallback = '') => process.env[key]?.trim() || fallback;
// a short one could be guessed, which is worse than none
const secret = (key: string) => {
  const value = env(key);
  if (value && value.length < 32) throw new Error(`${key} needs at least 32 random characters`);
  return value;
};
// point DATA_DIR at a mounted disk in production so snipes survive a redeploy
const dataDir = path.resolve(process.cwd(), env('DATA_DIR', 'data'));
// a bare file name lives in DATA_DIR, anything with a slash is taken from /server as before
const dataPath = (key: string, file: string) => {
  const value = env(key, file);
  return /[\\/]/.test(value) ? path.resolve(process.cwd(), value) : path.resolve(dataDir, value);
};

export const config = {
  port: Number(env('PORT', '4000')),
  clientOrigin: origins(
    env('CLIENT_ORIGIN', 'http://localhost:5173')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
  ),
  // where receipt links point; the first allowed origin is the deployed client
  publicAppUrl: env('PUBLIC_APP_URL', '') || env('CLIENT_ORIGIN', 'http://localhost:5173').split(',')[0].trim(),
  // Postgres connection string. Empty = JSON files in DATA_DIR
  databaseUrl: env('DATABASE_URL'),
  // signs logins. Empty = derived from the treasury's secret
  sessionSecret: secret('SESSION_SECRET'),
  // encrypts who gets paid before it's stored. Losing it means losing those recipients
  dataKey: secret('DATA_KEY'),
  // the "simulate" and "next month now" buttons. Off for anything real
  demo: env('DEMO_MODE', 'true') !== 'false',
  revokedFile: dataPath('REVOKED_FILE', 'revoked.json'),
  gaianUsersFile: dataPath('GAIAN_USERS_FILE', 'gaian-users.json'),
  profilesFile: dataPath('PROFILES_FILE', 'profiles.json'),
  confirmFile: dataPath('CONFIRM_PASSKEYS_FILE', 'confirm-passkeys.json'),
  dataKeyFile: dataPath('DATA_KEY_FILE', 'datakey.json'),
  passkeysFile: dataPath('PASSKEYS_FILE', 'passkeys.json'),
  snipesFile: dataPath('SNIPES_FILE', 'snipes.json'),

  reflector: {
    // Testnet crypto feed (base USD). Used for XLM/USD.
    contractId: env('REFLECTOR_CONTRACT_ID', 'CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63'),
    rpcUrl: env('SOROBAN_RPC_URL', 'https://soroban-testnet.stellar.org'),

    // The testnet FX feed has no PHP, BRL or TRY, so currencies come from Reflector's
    // mainnet FX feed. Read-only simulation: no account, no fees, no funds.
    fxContractId: env('REFLECTOR_FX_CONTRACT_ID', 'CBKGPWGKSKZF52CFHMTRR23TBWTPMRDIYZ4O2P5VS65BMHYH4DXMCJZC'),
    fxRpcUrl: env('REFLECTOR_FX_RPC_URL', 'https://mainnet.sorobanrpc.com'),
    // asked when the first one is down or has had enough of us
    fxRpcBackupUrl: env('REFLECTOR_FX_RPC_BACKUP_URL', 'https://rpc.lightsail.network'),

    cacheTtlMs: Number(env('RATES_CACHE_TTL_MS', '30000')),
    timeoutMs: Number(env('RATES_TIMEOUT_MS', '8000')),
    cacheFile: dataPath('RATES_CACHE_FILE', 'rates-cache.json'),
    historyFile: dataPath('RATES_HISTORY_FILE', 'rates-history.json'),
  },

  telegram: {
    // from @BotFather. Leave empty and alerts are simply off.
    botToken: env('TELEGRAM_BOT_TOKEN'),
    apiBase: env('TELEGRAM_API_BASE', 'https://api.telegram.org'),
    linksFile: dataPath('TELEGRAM_FILE', 'telegram.json'),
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
    walletFile: dataPath('TREASURY_FILE', 'treasury.json'),
    // where deposits go. Empty = looked up from Fystack (or the treasury without Fystack)
    vaultAddress: env('VAULT_ADDRESS'),
    // an unsigned snipe is dropped after this long
    depositWindowMin: Number(env('DEPOSIT_WINDOW_MIN', '30')),
  },

  // Smart contract that holds new deposits until the rate arrives. Empty = the vault holds them
  escrowContract: env('ESCROW_CONTRACT_ID'),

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

  // the last leg of a QR payout, in the family's currency. Sandbox only
  gaian: {
    apiKey: env('GAIAN_API_KEY'),
    apiSecret: env('GAIAN_API_SECRET'),
    // A sandbox user that passed the ID check. Only used with DEMO_MODE on, for senders who
    // haven't done their own.
    userId: env('GAIAN_USER_ID'),
    // Refunds we pay ourselves when Gaian took the money and failed, per 24 hours.
    // Past this they wait until someone raises it or the day is over.
    refundLimitXlm: Number(env('GAIAN_REFUND_LIMIT_XLM', '20000')),
  },
};

// without the demo nobody sends under the shared user, so it isn't needed
export const gaianConfigured = Boolean(config.gaian.apiKey && config.gaian.apiSecret && (config.gaian.userId || !config.demo));

export const fystackConfigured = Boolean(
  config.fystack.apiKey && config.fystack.apiSecret && config.fystack.workspaceId && config.fystack.walletId,
);
