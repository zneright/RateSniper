import { useCallback, useEffect, useState } from 'react';
import { t } from '../i18n';
import { getIdentity, startIdCheck, type Identity } from '../lib/api';
import { countryName, PAIR_BY_ID } from '../lib/pairs';
import type { Pair } from '../lib/types';
import { Icon } from './Icon';
import { Button } from './ui';

const ASK_AGAIN_MS = 6_000;
const GIVE_UP_MS = 15 * 60_000;

// Gaian checks the ID of whoever sends, once, on its own page. This shows where that stands for
// the country picked and opens the page.
export function IdCheck({ pair }: { pair: Pair }) {
  const [id, setId] = useState<Identity | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [waitingSince, setWaitingSince] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(
    () =>
      getIdentity().then(
        (next) => {
          setId(next);
          setProblem(null);
        },
        (err) => setProblem(err instanceof Error ? err.message : String(err)),
      ),
    [],
  );
  useEffect(() => void load(), [load]);

  const status = id?.markets[pair];
  const done = status === 'APPROVED' || status === 'REJECTED';

  // they're doing the check in another tab
  useEffect(() => {
    if (!waitingSince || done) return;
    const timer = window.setInterval(() => {
      if (Date.now() - waitingSince > GIVE_UP_MS) return window.clearInterval(timer);
      if (!document.hidden) void load();
    }, ASK_AGAIN_MS);
    const back = () => !document.hidden && void load();
    document.addEventListener('visibilitychange', back);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', back);
    };
  }, [waitingSince, done, load]);

  const start = async () => {
    // opened during the click, or the browser blocks it
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    setBusy(true);
    setProblem(null);
    try {
      const { url } = await startIdCheck();
      setLink(url);
      setWaitingSince(Date.now());
      if (url && tab) tab.location.replace(url);
      else tab?.close();
      if (!url) await load();
    } catch (err) {
      tab?.close();
      setProblem(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  if (!id || !status) {
    return problem ? (
      <p className="text-xs text-negative">
        {problem}{' '}
        <button type="button" className="font-medium text-accent hover:underline" onClick={() => void load()}>
          {t('Try again')}
        </button>
      </p>
    ) : null;
  }

  const country = countryName(PAIR_BY_ID[pair]);

  if (status === 'APPROVED') {
    return (
      <p className="flex items-center gap-2 text-[13px] text-positive">
        <Icon name="check" className="size-4" />
        {t('Your ID is checked for {country}', { country })}
      </p>
    );
  }

  if (status === 'REJECTED') {
    return (
      <div className="rounded-xl border border-negative/30 bg-negative/[0.06] px-4 py-3 text-[13px]">
        <p className="font-medium text-negative">{t("Your ID check wasn't accepted for {country}", { country })}</p>
        <p className="mt-1 text-muted">{t("You can't send there by QR code. A Stellar address still works.")}</p>
      </div>
    );
  }

  const opened = waitingSince !== null || status === 'PENDING';
  return (
    <div className="rounded-xl border border-line-strong px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-56">
          <p className="text-[14px] font-medium">{opened ? t('Waiting for your ID check') : t('Your ID check')}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted">
            {id.shared
              ? t('Optional on this demo. Skip it and your payment goes out under a shared test ID.')
              : t('Needed once before you can send by QR code.')}
          </p>
        </div>
        {link ? (
          <a href={link} target="_blank" rel="noopener noreferrer" className="text-[13px] font-medium text-accent hover:underline">
            {t('Open the check')} ↗
          </a>
        ) : (
          <Button type="button" size="sm" loading={busy} onClick={() => void start()}>
            {opened ? t('Open the check') : t('Start ID check')}
          </Button>
        )}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-warn">{t("This is a test check. Pick a test result and use a sample document, never your real ID.")}</p>
      {problem && <p className="mt-2 text-xs text-negative">{problem}</p>}
    </div>
  );
}
