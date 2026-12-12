import { useCallback, useEffect, useRef, useState } from 'react';
import { getLang, t } from '../i18n';
import { getTelegram, linkTelegram, testTelegram, unlinkTelegram, type TelegramStatus } from '../lib/api';
import { useSessionReady } from '../hooks/useSession';
import { useToast } from './Toast';
import { Button, Card } from './ui';

const errorText = (err: unknown) => (err instanceof Error ? err.message : t('Something went wrong'));

export function TelegramAlerts({ owner }: { owner: string | null }) {
  const toast = useToast();
  const [status, setStatus] = useState<TelegramStatus | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [busy, setBusy] = useState<'link' | 'test' | 'off' | null>(null);
  const waitUntil = useRef(0);
  const ready = useSessionReady(owner);

  const refresh = useCallback(async () => {
    if (!owner || !ready) return setStatus(null);
    try {
      setStatus(await getTelegram(owner));
    } catch {
      // the offline banner already covers a down server
    }
  }, [owner, ready]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // after handing the user to Telegram, watch for the bot to confirm the link
  useEffect(() => {
    if (!waiting || !owner) return;
    const timer = setInterval(async () => {
      const next = await getTelegram(owner).catch(() => null);
      if (next?.linked) {
        setStatus(next);
        setWaiting(false);
        toast({ tone: 'ok', title: 'Telegram connected', body: 'Alerts for this wallet will arrive there.' });
      } else if (Date.now() > waitUntil.current) {
        setWaiting(false);
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [waiting, owner, toast]);

  if (!owner) {
    return <Shell muted>{t('Sign in to get a Telegram message on your phone when a snipe fires.')}</Shell>;
  }
  if (status && !status.enabled) {
    return (
      <Shell muted>
        {t('Not set up on this server yet. Add TELEGRAM_BOT_TOKEN to the server environment and restart it.')}
      </Shell>
    );
  }

  const connect = async () => {
    // open the tab inside the click so popup blockers allow it, then point it at the bot
    const tab = window.open('', '_blank');
    setBusy('link');
    try {
      const { url, expiresInMin } = await linkTelegram(owner, getLang());
      if (tab) tab.location.href = url;
      else window.location.href = url;
      waitUntil.current = Date.now() + expiresInMin * 60_000;
      setWaiting(true);
    } catch (err) {
      tab?.close();
      toast({ tone: 'error', title: "Couldn't start linking", body: errorText(err) });
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    setBusy('test');
    try {
      await testTelegram(owner);
      toast({ tone: 'ok', title: 'Test alert sent', body: 'Check Telegram.' });
    } catch (err) {
      toast({ tone: 'error', title: 'Test alert failed', body: errorText(err) });
      void refresh();
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async () => {
    setBusy('off');
    try {
      await unlinkTelegram(owner);
      await refresh();
      toast({ tone: 'ok', title: 'Telegram alerts off' });
    } catch (err) {
      toast({ tone: 'error', title: "Couldn't turn alerts off", body: errorText(err) });
    } finally {
      setBusy(null);
    }
  };

  if (status?.linked) {
    return (
      <Shell
        action={
          <div className="flex gap-2">
            <Button size="sm" loading={busy === 'test'} onClick={test}>
              {t('Send test')}
            </Button>
            <Button size="sm" variant="ghost" loading={busy === 'off'} onClick={disconnect}>
              {t('Turn off')}
            </Button>
          </div>
        }
      >
        <span className="text-positive">{t('On')}</span>
        {status.name && <> · {status.name}</>}
      </Shell>
    );
  }

  return (
    <Shell
      action={
        <Button size="sm" loading={busy === 'link'} disabled={!status} onClick={connect}>
          {waiting ? t('Open Telegram again') : t('Connect Telegram')}
        </Button>
      }
    >
      {waiting ? t('Press Start in the Telegram chat that opened…') : t('Get a message when a snipe fires, refunds or fails.')}
    </Shell>
  );
}

function Shell({ children, action, muted }: { children: React.ReactNode; action?: React.ReactNode; muted?: boolean }) {
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight">{t('Telegram alerts')}</h2>
          <p className={`mt-0.5 text-[13px] ${muted ? 'text-muted' : 'text-fg'}`}>{children}</p>
        </div>
        {action}
      </div>
    </Card>
  );
}
