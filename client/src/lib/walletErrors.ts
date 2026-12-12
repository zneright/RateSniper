// Cavos errors are written for developers; say what the user can actually do.
export function walletErrorText(err: unknown, fallback = 'Something went wrong'): string {
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (/vault: .* did not load/i.test(msg)) {
    return "Cavos's wallet service didn't load in time. Check your connection, or allow this site in any ad or tracking blocker, then try again.";
  }
  if (/window was closed/i.test(msg)) return 'The Cavos window was closed before it finished.';
  if (/not an authorized signer/i.test(msg)) return "This browser can't sign for your wallet. Use the browser you first signed in with.";
  return msg || fallback;
}

export const isVaultLoadError = (err: unknown) => err instanceof Error && /vault: .* did not load/i.test(err.message);
