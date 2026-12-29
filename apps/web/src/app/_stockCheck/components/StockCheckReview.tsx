'use client';

import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import Dialog from '@/app/_ui/components/Dialog/Dialog';
import DialogBody from '@/app/_ui/components/Dialog/DialogBody';
import DialogContent from '@/app/_ui/components/Dialog/DialogContent';
import DialogHeader from '@/app/_ui/components/Dialog/DialogHeader';
import DialogTitle from '@/app/_ui/components/Dialog/DialogTitle';
import useTRPC from '@/lib/trpc/browser';

import StockCheckActions from './StockCheckActions';
import StockCheckSeverityDot from './StockCheckSeverityDot';
import {
  STOCK_CHECK_GROUPS,
  STOCK_CHECK_GROUP_ORDER,
  STOCK_EXPLORER_URL,
} from '../constants/stockCheckSettings';
import type { StockCheckGroup } from '../types/StockCheck';

export interface StockCheckReviewProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Start filtered to one group */
  initialGroup?: StockCheckGroup;
  /** Start on the groups the signed-in person looks after */
  initialMine?: boolean;
  /** Label for the person's own chip, e.g. "Yours 14" */
  mineLabel?: string;
}

type Scope = 'mine' | 'all' | StockCheckGroup;

/**
 * The stock checker's review: one finding at a time
 *
 * Each card says what is wrong in plain words and offers the existing staff
 * action that puts it right, or Dismiss with a short reason. A fix made from
 * the card also closes the card (recorded as a dismissal with what was done),
 * and the next run confirms the problem has gone.
 *
 * @example
 *   <StockCheckReview open={open} onOpenChange={setOpen} />
 */
const StockCheckReview = ({
  open,
  onOpenChange,
  initialGroup,
  initialMine,
  mineLabel = 'Yours',
}: StockCheckReviewProps) => {
  const api = useTRPC();
  const queryClient = useQueryClient();
  const startScope: Scope = initialGroup ?? (initialMine ? 'mine' : 'all');
  const [scope, setScope] = useState<Scope>(startScope);
  const [index, setIndex] = useState(0);
  const [dismissing, setDismissing] = useState(false);
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (open) {
      setScope(startScope);
      setIndex(0);
    }
  }, [open, startScope]);

  const { data: queue = [], isLoading } = useQuery({
    ...api.stockCheck.getQueue.queryOptions(
      scope === 'mine' ? { mine: true } : scope === 'all' ? undefined : { group: scope },
    ),
    enabled: open,
  });

  // Keep the position inside the list as cards leave it
  useEffect(() => {
    if (index > 0 && index >= queue.length) setIndex(Math.max(queue.length - 1, 0));
  }, [index, queue.length]);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: api.stockCheck.getQueue.queryKey() });
    void queryClient.invalidateQueries({ queryKey: api.stockCheck.getSummary.queryKey() });
  };

  const dismiss = useMutation({
    ...api.stockCheck.dismiss.mutationOptions(),
    onSuccess: () => {
      setDismissing(false);
      setReason('');
      refresh();
    },
    onError: (err) => toast.error(`Not dismissed: ${err.message}`),
  });

  const item = queue[index];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Stock checks to decide</DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {(['mine', 'all', ...STOCK_CHECK_GROUP_ORDER] as Scope[]).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => {
                  setScope(g);
                  setIndex(0);
                }}
                className={`h-7 rounded-full border px-2.5 text-xs font-medium ${
                  scope === g
                    ? 'border-text-primary bg-text-primary text-surface-primary'
                    : 'border-border-primary bg-surface-primary text-text-muted hover:text-text-primary'
                }`}
              >
                {g === 'mine' ? mineLabel : g === 'all' ? 'All' : STOCK_CHECK_GROUPS[g].label}
              </button>
            ))}
          </div>

          {isLoading ? (
            <p className="text-sm text-text-muted">Loading…</p>
          ) : !item ? (
            <p className="py-6 text-center text-sm text-text-muted">
              {scope === 'mine' ? 'Nothing for you to decide.' : 'Nothing to decide here.'}
            </p>
          ) : (
            <div className="space-y-3 rounded-xl border border-border-muted bg-surface-primary p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <StockCheckSeverityDot severity={item.severity} />
                  <span className="text-sm font-semibold text-text-primary">{item.title}</span>
                </div>
                <span className="flex-none text-xs tabular-nums text-text-muted">
                  {index + 1} of {queue.length}
                </span>
              </div>

              {(item.context.productName || item.context.lwin18) && (
                <p className="text-xs text-text-muted">
                  {[
                    item.context.productName,
                    item.context.locationCode ? `Bay ${item.context.locationCode}` : null,
                    item.context.ownerName,
                    item.context.cases != null ? `${item.context.cases} case${item.context.cases === 1 ? '' : 's'}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  {item.context.lwin18 ? <span className="ml-1 font-mono">{item.context.lwin18}</span> : null}
                </p>
              )}

              <p className="text-sm text-text-primary">{item.what}</p>
              {item.advice ? <p className="text-sm text-text-muted">{item.advice}</p> : null}

              <StockCheckActions
                key={item.id}
                item={item}
                onFixed={(fixReason) => dismiss.mutate({ id: item.id, reason: fixReason })}
              />

              {dismissing ? (
                <form
                  className="flex gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (reason.trim().length >= 3) dismiss.mutate({ id: item.id, reason: reason.trim() });
                  }}
                >
                  <input
                    autoFocus
                    className="h-9 min-w-0 flex-1 rounded-lg border border-border-primary bg-surface-primary px-2.5 text-sm"
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    placeholder="Why, e.g. recorded right, checked the case"
                    aria-label="Reason for dismissing"
                  />
                  <button
                    type="submit"
                    disabled={reason.trim().length < 3 || dismiss.isPending}
                    className="h-9 rounded-lg border border-text-primary bg-text-primary px-3 text-sm font-medium text-surface-primary disabled:opacity-50"
                  >
                    Dismiss
                  </button>
                </form>
              ) : (
                <div className="flex flex-wrap items-center gap-3 border-t border-border-muted pt-3 text-sm">
                  <button
                    type="button"
                    onClick={() => setDismissing(true)}
                    className="font-medium text-text-muted hover:text-text-primary"
                  >
                    Dismiss…
                  </button>
                  {item.context.lwin18 && !item.actions.some((a) => a.kind === 'link' && a.href.startsWith(STOCK_EXPLORER_URL)) ? (
                    <Link
                      href={`${STOCK_EXPLORER_URL}?q=${encodeURIComponent(item.context.lwin18)}`}
                      className="font-medium text-text-muted hover:text-text-primary"
                      onClick={() => onOpenChange(false)}
                    >
                      Open in Stock Explorer
                    </Link>
                  ) : null}
                </div>
              )}
            </div>
          )}

          {queue.length > 1 && (
            <div className="flex justify-between">
              <button
                type="button"
                disabled={index === 0}
                onClick={() => {
                  setIndex((i) => Math.max(i - 1, 0));
                  setDismissing(false);
                }}
                className="flex h-8 items-center gap-1 rounded-lg px-2 text-sm text-text-muted hover:text-text-primary disabled:opacity-40"
              >
                <IconChevronLeft size={14} /> Back
              </button>
              <button
                type="button"
                disabled={index >= queue.length - 1}
                onClick={() => {
                  setIndex((i) => Math.min(i + 1, queue.length - 1));
                  setDismissing(false);
                }}
                className="flex h-8 items-center gap-1 rounded-lg px-2 text-sm text-text-muted hover:text-text-primary disabled:opacity-40"
              >
                Skip <IconChevronRight size={14} />
              </button>
            </div>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
};

export default StockCheckReview;
