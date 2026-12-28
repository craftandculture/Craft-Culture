'use client';

import { IconShieldCheck } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import useTRPC from '@/lib/trpc/browser';

import StockCheckFixesSheet from './StockCheckFixesSheet';
import StockCheckReview from './StockCheckReview';
import StockCheckSeverityDot from './StockCheckSeverityDot';
import { STOCK_CHECK_GROUPS, STOCK_CHECK_GROUP_ORDER } from '../constants/stockCheckSettings';
import type { StockCheckGroup, StockCheckSeverity } from '../types/StockCheck';

/** "02:00 today", "02:00 yesterday" or "27 Dec", in Dubai time */
const describeRun = (iso: string) => {
  const at = new Date(iso);
  const day = (d: Date) => d.toLocaleDateString('en-GB', { timeZone: 'Asia/Dubai' });
  const time = at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' });
  const now = new Date();
  if (day(at) === day(now)) return `${time} today`;
  if (day(at) === day(new Date(now.getTime() - 86_400_000))) return `${time} yesterday`;
  return at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Dubai' });
};

/**
 * The Stock checks card above the Stock Explorer tiles: counts only
 *
 * When the nightly checker last ran, what it fixed on its own (or would have,
 * in shadow mode) with a way to undo, and how many findings wait for a
 * decision by group, with Review. Hidden until the checker's tables exist.
 * Opens straight into the review with `?review=1`, or the fixes with
 * `?fixes=1` (the Slack post and the Home card link there).
 *
 * @example
 *   <StockChecksCard />
 */
const StockChecksCard = () => {
  const api = useTRPC();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewGroup, setReviewGroup] = useState<StockCheckGroup | undefined>();
  const [fixesOpen, setFixesOpen] = useState(false);

  const { data: summary } = useQuery(api.stockCheck.getSummary.queryOptions());

  useEffect(() => {
    if (searchParams.get('review')) setReviewOpen(true);
    if (searchParams.get('fixes')) setFixesOpen(true);
  }, [searchParams]);

  const runNow = useMutation({
    ...api.stockCheck.runNow.mutationOptions(),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: api.stockCheck.getSummary.queryKey() });
      void queryClient.invalidateQueries({ queryKey: api.stockCheck.getQueue.queryKey() });
      toast.success(
        result.ran
          ? `Checked: ${result.findings} to decide, ${result.fixesDue} safe fix${result.fixesDue === 1 ? '' : 'es'}${result.shadow ? ' (shadow: none applied)' : ''}`
          : result.reason,
      );
    },
    onError: (err) => toast.error(`Check failed: ${err.message}`),
  });

  if (!summary?.ready) return null;

  const groups = summary.groups as Partial<Record<StockCheckGroup, { open: number; worst: StockCheckSeverity }>>;
  const fixedCount = summary.shadow ? summary.wouldFixRecently : summary.fixedRecently;

  return (
    <div className="rounded-xl border border-border-muted bg-surface-primary px-4 py-3 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-text-muted">
        <div className="flex items-center gap-1.5">
          <IconShieldCheck size={14} className="text-text-muted" />
          <span className="font-semibold text-text-primary">Stock checks</span>
          <span>· {summary.lastRunAt ? `last run ${describeRun(summary.lastRunAt)}` : 'not run yet'}</span>
          {summary.shadow ? (
            <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">
              Shadow
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-3">
          {fixedCount > 0 ? (
            <button type="button" onClick={() => setFixesOpen(true)} className="hover:text-text-primary">
              {summary.shadow ? 'Would fix' : 'Fixed overnight'} {fixedCount} ·{' '}
              <span className="font-medium underline-offset-2 hover:underline">{summary.shadow ? 'See' : 'Undo'}</span>
            </button>
          ) : null}
          <button
            type="button"
            disabled={runNow.isPending}
            onClick={() => runNow.mutate()}
            className="hover:text-text-primary disabled:opacity-50"
          >
            {runNow.isPending ? 'Checking…' : 'Run now'}
          </button>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="text-text-muted">
            Needs a decision <span className="font-semibold text-text-primary tabular-nums">{summary.needsDecision}</span>
          </span>
          {STOCK_CHECK_GROUP_ORDER.filter((g) => groups[g]?.open).map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => {
                setReviewGroup(g);
                setReviewOpen(true);
              }}
              className="flex items-center gap-1.5 text-text-muted hover:text-text-primary"
            >
              <StockCheckSeverityDot severity={groups[g]!.worst} />
              {STOCK_CHECK_GROUPS[g].label} <span className="tabular-nums">{groups[g]!.open}</span>
            </button>
          ))}
        </div>
        {summary.needsDecision > 0 ? (
          <button
            type="button"
            onClick={() => {
              setReviewGroup(undefined);
              setReviewOpen(true);
            }}
            className="h-8 rounded-lg border border-text-primary bg-text-primary px-3 text-sm font-medium text-surface-primary"
          >
            Review {summary.needsDecision}
          </button>
        ) : null}
      </div>

      <StockCheckReview open={reviewOpen} onOpenChange={setReviewOpen} initialGroup={reviewGroup} />
      <StockCheckFixesSheet open={fixesOpen} onOpenChange={setFixesOpen} />
    </div>
  );
};

export default StockChecksCard;
