// an error and everything it wraps; the passkey libraries nest the browser's own error
function causes(err: unknown, depth = 5): Error[] {
  return err instanceof Error && depth > 0 ? [err, ...causes(err.cause, depth - 1)] : [];
}

// Cavos errors are written for developers; say what the user can actually do.
export function walletErrorText(err: unknown, fallback = 'Something went wrong'): string {
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (/vault: .* did not load/i.test(msg)) {
    return "Cavos's wallet service didn't load in time. Check your connection, or allow this site in any ad or tracking blocker, then try again.";
  }
  // what the browser says when the prompt is dismissed, times out or has no passkey to offer
  if (causes(err).some((e) => e.name === 'NotAllowedError' || e.name === 'AbortError')) return 'The passkey prompt was closed, or this device has no passkey for RateSniper.';
  if (/(passkey|webauthn) (registration|authentication) failed/i.test(msg)) return "Your device couldn't finish the passkey step. Try again.";
  if (/window was closed/i.test(msg)) return 'The Cavos window was closed before it finished.';
  if (/not an authorized signer/i.test(msg)) return "This browser can't sign for your wallet. Use the browser you first signed in with.";
  return msg || fallback;
}

export const isVaultLoadError = (err: unknown) => err instanceof Error && /vault: .* did not load/i.test(err.message);
