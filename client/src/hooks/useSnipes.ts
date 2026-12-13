import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { useToast } from '../components/Toast';
import { cancelSnipe, createSnipe, editSnipe, startNextMonth, type SnipeEdit, getDeposit, type DepositRequest, listSnipes, simulateSnipe, reportTakenBack, submitDeposit, type WalletProof } from '../lib/api';
import { saveEscrows } from '../lib/escrow';
import { answerWithPasskey } from '../lib/passkey';
import { explorerTxUrl } from '../lib/stellar';
import { walletErrorText } from '../lib/walletErrors';
import { formatLocal, formatRate, formatSavings, localPending, savingsOf } from '../lib/format';
import type { EscrowRef, Snipe, SnipeDraft } from '../lib/types';

const PROVIDER = { fystack: 'Fystack', 'stellar-testnet': 'the testnet treasury' } as const;

const stateKey = (s: Snipe) => `${s.status}:${s.payout?.status ?? ''}:${s.refund?.status ?? ''}:${s.local?.status ?? ''}`;

const xlm = (amount: string) => `${Number(amount).toLocaleString('en-US', { maximumFractionDigits: 2 })} XLM`;

const errText = (err: unknown) => (err ? walletErrorText(err) : undefined);

function paidLine(s: Snipe) {
  const p = s.payout;
  if (!p) return undefined;
  const amount = Number(p.amount);
  const sent = Number.isFinite(amount) ? `${amount.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${p.asset}` : p.asset;
  const sv = savingsOf(s);
  const extra = sv && sv.value !== undefined ? ` ${formatSavings(sv)}.` : '';
  return t('{pair} at {rate}. Sent {sent} via {provider}.', { pair: s.pair, rate: formatRate(s.pair, s.executedRate), sent, provider: PROVIDER[p.provider] }) + extra;
}

// The server owns snipes. We poll so executions done by the background worker
// show up (and get announced) without a refresh.
// gate: a signed-in wallet's list only loads once the server has its session
export interface SnipeGate {
  ready: boolean;
  message: string | null;
  retry?: () => void;
}

export function useSnipes(
  owner: string,
  signDeposit?: (d: DepositRequest) => Promise<string>,
  gate: SnipeGate = { ready: true, message: null },
  approve?: () => Promise<WalletProof>,
  withdraw?: (e: EscrowRef) => Promise<string>,
  intervalMs = 10_000,
) {
  const toast = useToast();
  const [snipes, setSnipes] = useState<Snipe[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const ownerRef = useRef(owner);
  ownerRef.current = owner;
  // last state we've shown per snipe, null until the first load for this owner
  const seen = useRef<Map<string, string> | null>(null);
  const inFlight = useRef<string | null>(null);

  const announce = useCallback(
    (rows: Snipe[]) => {
      const prev = seen.current;
      seen.current = new Map(rows.map((s) => [s.id, stateKey(s)]));
      if (!prev) return;

      for (const s of rows) {
        const before = prev.get(s.id);
        // the demo panel reports its own result
        if (!before || before === stateKey(s) || s.id === inFlight.current) continue;
        const [wasStatus, wasPayout] = before.split(':');

        // the payout was announced already, this is the last step moving along
        if (s.status === 'EXECUTED' && wasStatus === 'EXECUTED' && wasPayout === 'SUCCESS') {
          if (s.local?.status === 'COMPLETED') {
            toast({
              tone: 'ok',
              title: 'Your family was paid',
              body: t("{amount} through Gaian's sandbox.", { amount: formatLocal(s.pair, s.local.amount) }),
              link: s.local.explorerUrl ? { href: s.local.explorerUrl, label: 'View transaction' } : undefined,
            });
          }
          continue;
        }

        if (s.status === 'ALERTED') {
          toast({ tone: 'ok', title: t('Rate alert: {pair} hit {rate}', { pair: s.pair, rate: formatRate(s.pair, s.executedRate) }), body: t('At or above your {rate} target.', { rate: formatRate(s.pair, s.targetRate) }) });
        } else if (s.status === 'EXECUTED' && s.payout?.status === 'SUCCESS') {
          toast({
            tone: 'ok',
            title:
              s.triggeredBy === 'oracle' && wasPayout !== 'PENDING'
                ? s.triggerReason === 'stop-loss'
                  ? 'Stop-loss hit, payout sent'
                  : s.triggerReason === 'deadline'
                    ? 'Deadline reached, payout sent'
                    : 'Target hit, payout sent'
                : 'Payout confirmed',
            body: paidLine(s),
            link: s.payout.explorerUrl ? { href: s.payout.explorerUrl, label: 'View transaction' } : undefined,
          });
        } else if (s.status === 'EXECUTED' && s.payout?.status === 'PENDING') {
          toast({ title: 'Target hit, payout pending', body: s.payout.note });
        } else if (s.status === 'FAILED' && s.refund?.status === 'SUCCESS') {
          toast({
            tone: 'ok',
            title: wasStatus === 'FAILED' ? 'Refund sent' : 'Payout failed, deposit refunded',
            body: t('{amount} is back in your wallet.', { amount: xlm(s.refund.amount) }),
            link: s.refund.explorerUrl ? { href: s.refund.explorerUrl, label: 'View transaction' } : undefined,
          });
        } else if (s.status === 'FAILED' && wasStatus !== 'FAILED') {
          toast({ tone: 'error', title: 'Payout failed', body: s.error });
        } else if (s.status === 'WATCHING' && wasStatus === 'AWAITING_DEPOSIT') {
          toast({ tone: 'ok', title: 'Deposit confirmed', body: t('{pair} snipe is live.', { pair: s.pair }) });
        } else if (s.status === 'CANCELLED' && s.refund?.status === 'SUCCESS') {
          toast({
            tone: 'ok',
            title: 'Refund sent',
            body: t('{amount} is back in your wallet.', { amount: xlm(s.refund.amount) }),
            link: s.refund.explorerUrl ? { href: s.refund.explorerUrl, label: 'View transaction' } : undefined,
          });
        } else if (s.status === 'CANCELLED' && wasStatus === 'AWAITING_DEPOSIT') {
          toast({ title: 'Snipe dropped', body: s.error ?? 'It was never funded.' });
        }
      }
    },
    [toast],
  );

  const refresh = useCallback(async () => {
    const forOwner = owner;
    if (!gate.ready) return;
    try {
      const rows = await listSnipes(forOwner);
      if (ownerRef.current !== forOwner) return;
      announce(rows);
      setSnipes(rows);
      saveEscrows(forOwner, rows);
      setError(null);
    } catch (err) {
      if (ownerRef.current === forOwner) setError(err instanceof Error ? err.message : 'Could not load snipes');
    } finally {
      if (ownerRef.current === forOwner) setLoading(false);
    }
  }, [owner, announce, gate.ready]);

  useEffect(() => {
    seen.current = null;
    setSnipes([]);
    if (!gate.ready) {
      setLoading(!gate.message);
      setError(gate.message);
      return;
    }
    setLoading(true);
    setError(null);
    refresh();
    const id = window.setInterval(refresh, intervalMs);
    return () => window.clearInterval(id);
  }, [refresh, intervalMs, gate.ready, gate.message]);

  // the last step takes seconds, so look more often while one is under way
  const waiting = snipes.some(localPending);
  useEffect(() => {
    if (!waiting) return;
    const id = window.setInterval(refresh, 3_000);
    return () => window.clearInterval(id);
  }, [waiting, refresh]);

  const upsert = (s: Snipe) => {
    // we already show the result where the user clicked, don't toast it again on the next poll
    seen.current?.set(s.id, stateKey(s));
    setSnipes((prev) => [s, ...prev.filter((p) => p.id !== s.id)]);
  };

  // build the payment on the server, sign it in the user's wallet, let the server check and submit it
  const fund = useCallback(
    async (id: string) => {
      if (!signDeposit) {
        toast({ tone: 'error', title: 'Sign in to deposit' });
        return;
      }
      setPending(id);
      inFlight.current = id;
      try {
        const ask = await getDeposit(id);
        const confirm = ask.confirm ? await answerWithPasskey(ask.confirm.keyId, ask.confirm.challenge) : undefined;
        const live = await submitDeposit(id, await signDeposit(ask), confirm);
        upsert(live);
        toast({
          tone: 'ok',
          title: 'Deposit confirmed, snipe is live',
          body: t(live.deposit!.escrow ? 'The smart contract holds {amount}. Watching {pair} for {rate}.' : '{amount} is in the vault. Watching {pair} for {rate}.', { amount: xlm(live.deposit!.amount), pair: live.pair, rate: formatRate(live.pair, live.targetRate) }),
          link: live.deposit?.explorerUrl ? { href: live.deposit.explorerUrl, label: 'View deposit' } : undefined,
        });
      } catch (err) {
        toast({ tone: 'error', title: 'Deposit not sent', body: errText(err) });
      } finally {
        inFlight.current = null;
        setPending(null);
        refresh();
      }
    },
    [signDeposit, toast, refresh],
  );

  const nextMonth = useCallback(
    async (planId: string) => {
      setPending(planId);
      try {
        const { started } = await startNextMonth(planId);
        if (started) toast({ tone: 'ok', title: t('Month {m} started', { m: started.month ?? '' }), body: t('Watching {pair} for {rate}.', { pair: started.pair, rate: formatRate(started.pair, started.targetRate) }) });
      } catch (err) {
        toast({ tone: 'error', title: "Couldn't start the next month", body: errText(err) });
      } finally {
        setPending(null);
        refresh();
      }
    },
    [toast, refresh],
  );

  // errors go back to the form so it can show them next to the fields
  const edit = useCallback(
    async (id: string, patch: SnipeEdit) => {
      const updated = await editSnipe(id, patch.recipient && approve ? { ...patch, proof: await approve().catch((err) => Promise.reject(new Error(errText(err)))) } : patch);
      upsert(updated);
      toast({ tone: 'ok', title: 'Snipe updated', body: t('Now watching {pair} for {rate}.', { pair: updated.pair, rate: formatRate(updated.pair, updated.targetRate) }) });
    },
    [toast, approve],
  );

  const create = useCallback(
    async (draft: SnipeDraft) => {
      const snipe = await createSnipe(owner, draft);
      upsert(snipe);
      if (snipe.kind === 'plan' && snipe.status === 'WATCHING') {
        toast({ tone: 'ok', title: 'Monthly plan is live', body: 'Month 1 has started. It shows up under your snipes.' });
        refresh();
      } else if (snipe.kind === 'alert') {
        toast({ tone: 'ok', title: 'Alert set', body: t("We'll tell you when {pair} reaches {rate}.", { pair: snipe.pair, rate: formatRate(snipe.pair, snipe.targetRate) }) });
      } else if (snipe.status === 'AWAITING_DEPOSIT') {
        // not awaited: the form moves on to the list, where the row shows the deposit going through
        void fund(snipe.id);
      }
      return snipe;
    },
    [owner, toast, fund],
  );

  const simulate = useCallback(
    async (id: string) => {
      setPending(id);
      inFlight.current = id;
      setSnipes((prev) => prev.map((s) => (s.id === id ? { ...s, status: 'EXECUTING' } : s)));
      try {
        const updated = await simulateSnipe(id);
        upsert(updated);
        if (updated.status === 'ALERTED') {
          toast({ tone: 'ok', title: t('Rate alert: {pair} hit {rate}', { pair: updated.pair, rate: formatRate(updated.pair, updated.executedRate) }), body: 'This is what you get when the real rate gets there.' });
        }
        return updated;
      } finally {
        inFlight.current = null;
        setPending(null);
        refresh();
      }
    },
    [refresh, toast],
  );

  const cancel = useCallback(
    async (id: string) => {
      setPending(id);
      try {
        const updated = await cancelSnipe(id);
        upsert(updated);
        const r = updated.refund;
        toast(
          r?.status === 'SUCCESS'
            ? {
                tone: 'ok',
                title: 'Cancelled and refunded',
                body: t('{amount} is back in your wallet.', { amount: xlm(r.amount) }),
                link: r.explorerUrl ? { href: r.explorerUrl, label: 'View refund' } : undefined,
              }
            : updated.deposit?.txHash
              ? { title: 'Cancelled, refund on its way', body: r?.note ?? updated.error }
              : { title: 'Snipe cancelled', body: t("{pair} at {rate} won't be sent.", { pair: updated.pair, rate: formatRate(updated.pair, updated.targetRate) }) },
        );
      } catch (err) {
        toast({ tone: 'error', title: "Couldn't cancel", body: errText(err) });
        refresh();
      } finally {
        setPending(null);
      }
    },
    [toast, refresh],
  );

  // straight from the contract to the wallet; the server only hears about it afterwards
  const takeBack = useCallback(
    async (id: string) => {
      const s = snipes.find((x) => x.id === id);
      if (!s?.deposit?.escrow || !withdraw) return;
      setPending(id);
      try {
        const hash = await withdraw(s.deposit.escrow);
        toast({ tone: 'ok', title: 'You took it back', body: t('The smart contract sent the money to your wallet.'), link: { href: explorerTxUrl(hash), label: 'View transaction' } });
        const updated = await reportTakenBack(id).catch(() => null);
        if (updated) upsert(updated);
      } catch (err) {
        toast({ tone: 'error', title: "Couldn't take it back", body: errText(err) });
      } finally {
        setPending(null);
        refresh();
      }
    },
    [snipes, withdraw, toast, refresh],
  );

  return { snipes, takeBack, edit, nextMonth, loading, error, retry: gate.ready ? refresh : gate.retry, create, fund, simulate, cancel, pending, refresh };
}
