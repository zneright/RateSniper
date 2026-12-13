import { Address, nativeToScVal } from '@stellar/stellar-sdk';
import { AssembledTransaction } from '@stellar/stellar-sdk/contract';
import { ApiError, createPasskeyWallet, endSession, passkeyChallenge, passkeyToken, type DepositCall, type PasskeyAnswer } from './api';
import { clearSession, onSessionChange, saveSession, sessionFor } from './session';

// Passkey wallets: a Stellar smart contract that only obeys the passkey on your device.
// Passkey Kit is big, so it loads when someone actually uses one.

const KEY = 'rs:passkey';
const EVENT = 'rs:passkey';
export const RPC_URL = 'https://soroban-testnet.stellar.org';
export const PASSPHRASE = 'Test SDF Network ; September 2015';
const WALLET_WASM = '97ce047884106b1c6c3bb40b8973cc48db1c4dad95c9e20462bf2c701daa764e';

export interface PasskeyWallet {
  keyId: string;
  address: string;
}

export const passkeysSupported = () => typeof window.PublicKeyCredential === 'function';

// Signed in means: this browser knows the wallet and the server's session is still good.
// Once it lapses one tap signs in again; we never raise a passkey prompt unasked.
export function currentPasskey(): PasskeyWallet | null {
  try {
    const w = JSON.parse(localStorage.getItem(KEY) ?? 'null') as PasskeyWallet | null;
    return w?.address && w.keyId && sessionFor(w.address) ? w : null;
  } catch {
    return null;
  }
}

function remember(wallet: PasskeyWallet) {
  localStorage.setItem(KEY, JSON.stringify(wallet));
  window.dispatchEvent(new Event(EVENT));
}

export function forgetPasskey() {
  const w = currentPasskey();
  localStorage.removeItem(KEY);
  if (w) {
    endSession();
    clearSession(w.address);
  }
  window.dispatchEvent(new Event(EVENT));
}

export function onPasskeyChange(fn: () => void) {
  window.addEventListener(EVENT, fn);
  const off = onSessionChange(fn);
  return () => {
    window.removeEventListener(EVENT, fn);
    off();
  };
}

export async function openKit() {
  const [{ PasskeyKit, PasskeyClient, SACClient }, { MemoryStorage }] = await Promise.all([import('passkey-kit'), import('passkey-kit/storage')]);
  const kit = new PasskeyKit({
    rpcUrl: RPC_URL,
    networkPassphrase: PASSPHRASE,
    walletWasmHash: WALLET_WASM,
    rpId: window.location.hostname,
    allowedOrigins: [window.location.origin],
    storage: new MemoryStorage(),
  });
  return { kit, PasskeyClient, SACClient };
}

// Two prompts: one makes the passkey, one ties it to the new wallet's address.
export async function createPasskey(): Promise<void> {
  const { kit } = await openKit();
  // a discoverable passkey, so signing in later needs no username
  const made = await kit.createWallet('RateSniper', 'RateSniper', {
    authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
  });
  const session = await createPasskeyWallet(made.signedTx);
  saveSession(session.account, session);
  remember({ keyId: made.keyIdBase64, address: session.account });
}

// One prompt, answering a challenge the server just made. With a key id only that passkey will do.
export async function answerWithPasskey(keyId?: string, given?: string): Promise<PasskeyAnswer> {
  const [{ startAuthentication }, challenge] = await Promise.all([import('@simplewebauthn/browser'), given ?? passkeyChallenge().then((c) => c.challenge)]);
  const { id, response } = await startAuthentication({
    optionsJSON: {
      challenge,
      rpId: window.location.hostname,
      userVerification: 'required',
      timeout: 60_000,
      ...(keyId && { allowCredentials: [{ id: keyId, type: 'public-key' as const }] }),
    },
  });
  return { keyId: id, clientDataJSON: response.clientDataJSON, authenticatorData: response.authenticatorData, signature: response.signature };
}

// The passkey that confirms snipes on a Google or email wallet. It can't log in or hold money.
export async function makeConfirmPasskey(challenge: string, name: string) {
  const { startRegistration } = await import('@simplewebauthn/browser');
  const userId = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
  const { id, response } = await startRegistration({
    optionsJSON: {
      challenge,
      rp: { name: 'RateSniper', id: window.location.hostname },
      user: { id: userId, name: `RateSniper: ${name}`, displayName: name },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      // not offered on the log in screen, where it wouldn't work
      authenticatorSelection: { residentKey: 'discouraged', userVerification: 'required' },
      attestation: 'none',
      timeout: 60_000,
    },
  });
  return { keyId: id, clientDataJSON: response.clientDataJSON, publicKey: response.publicKey };
}

export async function signInWithPasskey(): Promise<void> {
  const answer = await answerWithPasskey();
  const session = await passkeyToken(answer);
  saveSession(session.account, session);
  remember({ keyId: answer.keyId, address: session.account });
}

// Signs one deposit out of the wallet. The server checks it and pays the network fee.
export async function signPasskeyTransfer(call: DepositCall): Promise<string> {
  const wallet = currentPasskey();
  if (!wallet || wallet.address !== call.from) throw new ApiError('Sign in with your passkey again to deposit', 401);
  const { kit, PasskeyClient, SACClient } = await openKit();
  // the server matched this address to the passkey when it signed in
  kit.wallet = new PasskeyClient({ contractId: wallet.address, rpcUrl: RPC_URL, networkPassphrase: PASSPHRASE });
  kit.keyId = wallet.keyId;
  let tx;
  if (call.escrowId) {
    const id = Uint8Array.from(call.escrowId.match(/../g)!, (h) => parseInt(h, 16));
    tx = await AssembledTransaction.build({
      contractId: call.contract,
      method: 'deposit',
      args: [new Address(call.from).toScVal(), nativeToScVal(id, { type: 'bytes' }), nativeToScVal(BigInt(call.amount), { type: 'i128' })],
      rpcUrl: RPC_URL,
      networkPassphrase: PASSPHRASE,
      parseResultXdr: () => null,
    });
    await kit.sign(tx);
  } else {
    tx = await new SACClient({ rpcUrl: RPC_URL, networkPassphrase: PASSPHRASE }).getSACClient(call.contract).transfer({ from: call.from, to: call.to, amount: BigInt(call.amount) });
    await kit.sign(tx);
  }
  if (!tx.built) throw new Error('The deposit could not be prepared');
  return tx.built.toXDR();
}
