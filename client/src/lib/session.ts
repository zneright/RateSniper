// The server-issued proof that this browser controls a wallet, kept per address.
interface Stored {
  token: string;
  expiresAt: string;
}

const key = (account: string) => `rs:session:${account}`;
const EVENT = 'rs:session';
// renew a little early so a request never goes out on a token about to lapse
const MARGIN_MS = 5 * 60 * 1000;

let active: string | null = null;

export function sessionFor(account: string): string | null {
  try {
    const raw = localStorage.getItem(key(account));
    if (!raw) return null;
    const s = JSON.parse(raw) as Stored;
    return new Date(s.expiresAt).getTime() - MARGIN_MS > Date.now() ? s.token : null;
  } catch {
    return null;
  }
}

export function saveSession(account: string, s: Stored) {
  localStorage.setItem(key(account), JSON.stringify(s));
  window.dispatchEvent(new Event(EVENT));
}

export function clearSession(account: string) {
  localStorage.removeItem(key(account));
  window.dispatchEvent(new Event(EVENT));
}

// the wallet whose token goes on outgoing requests
export function setActiveAccount(account: string | null) {
  active = account;
}

export function activeAccount() {
  return active;
}

export function authHeader(): Record<string, string> {
  const token = active ? sessionFor(active) : null;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function onSessionChange(fn: () => void) {
  window.addEventListener(EVENT, fn);
  window.addEventListener('storage', fn);
  return () => {
    window.removeEventListener(EVENT, fn);
    window.removeEventListener('storage', fn);
  };
}
