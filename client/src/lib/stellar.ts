import { passkeyBalance } from './api';

export const HORIZON_URL = (import.meta.env.VITE_HORIZON_URL || 'https://horizon-testnet.stellar.org').replace(/\/$/, '');
export const FRIENDBOT_URL = 'https://friendbot.stellar.org';

// Circle's testnet USDC. Mainnet uses a different issuer, so keep this configurable.
export const USDC_ISSUER =
  import.meta.env.VITE_USDC_ISSUER || 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';

// a passkey wallet is a smart contract, so its address starts with C
export const isPasskeyAddress = (address: string) => address.startsWith('C');

export const explorerAccountUrl = (address: string) =>
  `https://stellar.expert/explorer/testnet/${isPasskeyAddress(address) ? 'contract' : 'account'}/${address}`;

export const explorerTxUrl = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;

export interface AccountBalances {
  exists: boolean;
  xlm: number;
  usdc: number | null; // null = no trustline
}

interface HorizonBalance {
  asset_type: string;
  asset_code?: string;
  asset_issuer?: string;
  balance: string;
}

export async function fetchBalances(address: string, signal?: AbortSignal): Promise<AccountBalances> {
  if (isPasskeyAddress(address)) {
    const { xlm } = await passkeyBalance(address, signal);
    return { exists: xlm > 0, xlm, usdc: null };
  }
  const res = await fetch(`${HORIZON_URL}/accounts/${address}`, { signal });

  // Horizon 404s until the account holds the 1 XLM base reserve.
  if (res.status === 404) return { exists: false, xlm: 0, usdc: null };
  if (!res.ok) throw new Error(`Horizon returned ${res.status}`);

  const data = (await res.json()) as { balances: HorizonBalance[] };
  const native = data.balances.find((b) => b.asset_type === 'native');
  const usdc = data.balances.find((b) => b.asset_code === 'USDC' && b.asset_issuer === USDC_ISSUER);

  return {
    exists: true,
    xlm: native ? Number(native.balance) : 0,
    usdc: usdc ? Number(usdc.balance) : null,
  };
}

export async function fundWithFriendbot(address: string): Promise<'funded' | 'already-funded'> {
  const res = await fetch(`${FRIENDBOT_URL}?addr=${encodeURIComponent(address)}`);
  if (res.ok) return 'funded';

  const body = await res.json().catch(() => null);
  const detail: string = body?.detail ?? '';
  // Friendbot only creates accounts; it refuses ones that already exist.
  if (res.status === 400 && /already|exist|funded/i.test(detail)) return 'already-funded';
  throw new Error(detail || `Friendbot returned ${res.status}`);
}

export const explorerContractUrl = (id: string, network: 'testnet' | 'mainnet' = 'testnet') =>
  `https://stellar.expert/explorer/${network === 'mainnet' ? 'public' : 'testnet'}/contract/${id}`;
