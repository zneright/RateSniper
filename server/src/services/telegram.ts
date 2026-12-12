import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { asLang, tl, type Lang } from '../i18n.js';

const { botToken, apiBase, linksFile } = config.telegram;
const CODE_TTL_MS = 15 * 60_000;

interface Link {
  chatId: number;
  name?: string;
  linkedAt: string;
  lang?: Lang;
}

interface State {
  links: Record<string, Link>;
  codes: Record<string, { owner: string; expires: number; lang?: Lang }>;
  offset: number;
}

let state: State = { links: {}, codes: {}, offset: 0 };
let loaded = false;
let botUsername: string | null = null;

export const telegramEnabled = () => Boolean(botToken);

async function load() {
  if (loaded) return;
  try {
    state = { ...state, ...JSON.parse(await fs.readFile(linksFile, 'utf8')) };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('[telegram] could not read links:', (err as Error).message);
  }
  loaded = true;
}

async function persist() {
  await fs.mkdir(path.dirname(linksFile), { recursive: true });
  const tmp = `${linksFile}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(state, null, 2));
  await fs.rename(tmp, linksFile);
}

async function call<T>(method: string, body: Record<string, unknown>, timeoutMs = 10_000): Promise<T> {
  const res = await fetch(`${apiBase}/bot${botToken}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const json = (await res.json().catch(() => null)) as { ok: boolean; result: T; description?: string } | null;
  if (!json?.ok) throw new Error(json?.description ?? `telegram ${method} failed: ${res.status}`);
  return json.result;
}

export async function sendMessage(chatId: number, html: string) {
  return call('sendMessage', { chat_id: chatId, text: html, parse_mode: 'HTML', link_preview_options: { is_disabled: true } });
}

export async function linkStatus(owner: string) {
  await load();
  const link = state.links[owner];
  return { enabled: telegramEnabled(), bot: botUsername, linked: Boolean(link), name: link?.name, linkedAt: link?.linkedAt };
}

// A one-time code the user carries into the bot via its /start deep link.
export async function createLinkCode(owner: string, lang?: unknown) {
  await load();
  const now = Date.now();
  for (const [c, v] of Object.entries(state.codes)) if (v.expires < now || v.owner === owner) delete state.codes[c];
  const code = randomBytes(9).toString('base64url');
  state.codes[code] = { owner, expires: now + CODE_TTL_MS, lang: asLang(lang) };
  await persist();
  return { code, url: botUsername ? `https://t.me/${botUsername}?start=${code}` : null, expiresInMin: CODE_TTL_MS / 60_000 };
}

export async function unlink(owner: string) {
  await load();
  if (!state.links[owner]) return false;
  delete state.links[owner];
  await persist();
  return true;
}

// message: the text, or a builder that gets the language this wallet linked with
export async function notifyOwner(owner: string, message: string | ((lang: Lang) => string)) {
  if (!telegramEnabled()) return false;
  await load();
  const link = state.links[owner];
  if (!link) return false;
  try {
    await sendMessage(link.chatId, typeof message === 'string' ? message : message(link.lang ?? 'en'));
    return true;
  } catch (err) {
    const msg = (err as Error).message;
    // the user blocked the bot or deleted the chat: stop trying
    if (/blocked|chat not found|deactivated/i.test(msg)) await unlink(owner);
    console.warn(`[telegram] alert to ${owner.slice(0, 6)} failed:`, msg);
    return false;
  }
}

interface Update {
  update_id: number;
  message?: { text?: string; chat: { id: number; type: string }; from?: { first_name?: string; username?: string } };
}

async function handle(update: Update) {
  const msg = update.message;
  if (!msg?.text || msg.chat.type !== 'private') return;
  const [cmd, arg] = msg.text.trim().split(/\s+/, 2);
  const chatId = msg.chat.id;

  if (cmd === '/start' && arg) {
    const entry = state.codes[arg];
    delete state.codes[arg];
    if (!entry || entry.expires < Date.now()) {
      await persist();
      await sendMessage(chatId, 'That link has expired. Press <b>Connect Telegram</b> in RateSniper again to get a new one.');
      return;
    }
    state.links[entry.owner] = {
      chatId,
      name: msg.from?.username ? `@${msg.from.username}` : msg.from?.first_name,
      linkedAt: new Date().toISOString(),
      lang: entry.lang ?? 'en',
    };
    await persist();
    await sendMessage(
      chatId,
      tl(entry.lang ?? 'en', "Connected to wallet {wallet}. You'll get a message here when a snipe fires, is refunded or fails.\n\nSend /stop to turn alerts off.", { wallet: `<code>${short(entry.owner)}</code>` }),
    );
    return;
  }

  if (cmd === '/stop') {
    const owners = Object.entries(state.links).filter(([, l]) => l.chatId === chatId).map(([o]) => o);
    for (const o of owners) delete state.links[o];
    await persist();
    await sendMessage(chatId, owners.length ? 'Alerts are off. Connect again from RateSniper any time.' : 'No wallet is connected to this chat.');
    return;
  }

  await sendMessage(chatId, 'This bot only sends RateSniper alerts. Connect it from the Vault page in the app.');
}

// Long polling instead of a webhook: nothing to register, and it works the same locally and on Render.
// Telegram allows one poller per bot, so run a single server instance.
export async function startTelegram() {
  if (!telegramEnabled()) {
    console.log('[telegram] off (no TELEGRAM_BOT_TOKEN)');
    return;
  }
  await load();
  try {
    const me = await call<{ username: string }>('getMe', {});
    botUsername = me.username;
    await call('deleteWebhook', {});
    console.log(`[telegram] polling as @${botUsername}`);
  } catch (err) {
    console.warn('[telegram] bot token rejected, alerts are off:', (err as Error).message);
    return;
  }

  for (;;) {
    try {
      const updates = await call<Update[]>('getUpdates', { offset: state.offset, timeout: 25, allowed_updates: ['message'] }, 35_000);
      for (const u of updates) {
        state.offset = u.update_id + 1;
        await handle(u).catch((err) => console.warn('[telegram] update failed:', err.message));
      }
      if (updates.length) await persist();
    } catch (err) {
      const msg = (err as Error).message;
      if (/terminated by other getUpdates/i.test(msg)) console.warn('[telegram] another server is polling this bot');
      else if (!/abort|timeout/i.test(msg)) console.warn('[telegram] poll failed:', msg);
      await new Promise((r) => setTimeout(r, 5_000));
    }
  }
}

function short(address: string) {
  return `${address.slice(0, 5)}…${address.slice(-5)}`;
}
