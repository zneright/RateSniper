import 'dotenv/config';
import path from 'node:path';

const env = (key: string, fallback: string) => process.env[key]?.trim() || fallback;

export const config = {
  port: Number(process.env.PORT ?? 4000),
  clientOrigin: env('CLIENT_ORIGIN', 'http://localhost:5173')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  snipesFile: path.resolve(process.cwd(), env('SNIPES_FILE', 'data/snipes.json')),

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
    cacheFile: path.resolve(process.cwd(), env('RATES_CACHE_FILE', 'data/rates-cache.json')),
  },
};
