import { useState } from 'react';
import { t } from '../i18n';
import { inEscrow, savedEscrows } from '../lib/escrow';
import { explorerContractUrl } from '../lib/stellar';
import type { EscrowRef, Snipe } from '../lib/types';
import { walletErrorText } from '../lib/walletErrors';
import { Button } from './ui';

// Who holds the deposit, and the way to take it out without asking us.
export function EscrowLine({ snipe, disabled, onTakeBack }: { snipe: Snipe; disabled: boolean; onTakeBack: (id: string) => Promise<void> }) {
  const e = snipe.deposit?.escrow;
  if (!e || !snipe.deposit?.txHash || e.released || snipe.refund) return null;
  return (
    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      <a href={explorerContractUrl(e.contract)} target="_blank" rel="noreferrer" className="text-accent hover:underline">
        {t('Held by a smart contract')} ↗
      </a>
      {inEscrow(snipe) && (
        <button type="button" disabled={disabled} onClick={() => void onTakeBack(snipe.id)} className="cursor-pointer text-muted underline underline-offset-2 hover:text-fg disabled:cursor-default disabled:opacity-50">
          {t('Take it back myself')}
        </button>
      )}
    </p>
  );
}

// Shown when the snipe list can't load: deposits this device knows are in the contract.
export function EscrowRescue({ owner, onTakeBack }: { owner: string; onTakeBack: (e: EscrowRef) => Promise<string> }) {
  const [rows] = useState(() => savedEscrows(owner));
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<Record<string, string>>({});
  if (!rows.length) return null;

  const take = async (id: string, e: EscrowRef) => {
    setBusy(id);
    const said = await onTakeBack(e).then(
      () => t('Back in your wallet'),
      (err) => t(walletErrorText(err)),
    );
    setResult((r) => ({ ...r, [id]: said }));
    setBusy(null);
  };

  return (
    <div className="mx-auto mt-8 max-w-md border-t border-line pt-5 text-left">
      <p className="text-sm font-medium">{t('Your deposits are still safe')}</p>
      <p className="mt-1 text-[13px] leading-relaxed text-muted">{t('A smart contract holds them, not our server. You can take them back now, without us.')}</p>
      <ul className="mt-3 space-y-3">
        {rows.map((r) => (
          <li key={r.snipeId} className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
            <span className="num">{Number(r.amount).toLocaleString('en-US', { maximumFractionDigits: 2 })} XLM</span>
            {result[r.snipeId] ? (
              <span className="text-muted">{result[r.snipeId]}</span>
            ) : (
              <Button size="sm" loading={busy === r.snipeId} disabled={busy !== null} onClick={() => void take(r.snipeId, r)}>
                {t('Take it back')}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
