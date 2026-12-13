import { AuthError, proveWallet } from './auth.js';
import { isPasskeyWallet, provePasskey } from './passkey.js';

export const NEEDS_APPROVAL = { error: 'Approve the new recipient with your wallet first', code: 'approve' } as const;

// A login lives in the browser for a day and can be stolen. Changing who gets the money takes a
// signature the wallet makes on the spot, and each one works once.
export async function approvedBy(owner: string, proof: unknown): Promise<boolean> {
  const p = (proof ?? {}) as Record<string, unknown>;
  try {
    if (isPasskeyWallet(owner)) return (await provePasskey(p)) === owner;
    return typeof p.transaction === 'string' && (await proveWallet(p.transaction.slice(0, 20_000))) === owner;
  } catch (err) {
    if (err instanceof AuthError) return false;
    throw err;
  }
}
