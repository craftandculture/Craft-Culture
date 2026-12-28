'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import Sheet from '@/app/_ui/components/Sheet/Sheet';
import SheetContent from '@/app/_ui/components/Sheet/SheetContent';
import SheetTitle from '@/app/_ui/components/Sheet/SheetTitle';
import useTRPC from '@/lib/trpc/browser';

import type { StockCheckFixLine } from '../types/StockCheckQueue';

export interface StockCheckFixesSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** A logged value, made readable: counters and merges are stored as JSON */
const readable = (field: string, value: string | null) => {
  if (value == null || value.trim() === '') return 'blank';
  if (field === 'counters') {
    try {
      const parsed = JSON.parse(value) as { reserved?: number; available?: number };
      return `${parsed.reserved ?? '?'} reserved, ${parsed.available ?? '?'} available`;
    } catch {
      return value;
    }
  }
  if (field === 'merge') {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (Array.isArray(parsed)) return `${parsed.length} lines: ${parsed.map((row) => `${(row as { cases?: number }).cases ?? '?'} cs`).join(' + ')}`;
      return `one line of ${(parsed as { cases?: number }).cases ?? '?'} cases`;
    } catch {
      return value;
    }
  }
  return value;
};

const stateOf = (line: StockCheckFixLine) => {
  if (line.undoneAt) return { label: 'Undone', tone: 'text-text-muted' };
  if (line.shadow) return { label: 'Would fix', tone: 'text-amber-700 dark:text-amber-400' };
  if (line.skippedReason) return { label: `Skipped: ${line.skippedReason}`, tone: 'text-text-muted' };
  return { label: 'Fixed', tone: 'text-emerald-700 dark:text-emerald-400' };
};

/**
 * "Fixed overnight": every automatic change in the last 24 hours with its
 * before and after, and Undo on each line
 *
 * In shadow mode the lines are what would have been changed, for checking by
 * hand before shadow mode is switched off. Undo puts a value back only if
 * nobody has changed it since.
 *
 * @example
 *   <StockCheckFixesSheet open={open} onOpenChange={setOpen} />
 */
const StockCheckFixesSheet = ({ open, onOpenChange }: StockCheckFixesSheetProps) => {
  const api = useTRPC();
  const queryClient = useQueryClient();

  const { data: lines = [], isLoading } = useQuery({
    ...api.stockCheck.getFixes.queryOptions({}),
    enabled: open,
  });

  const undo = useMutation({
    ...api.stockCheck.undoFix.mutationOptions(),
    onSuccess: () => {
      toast.success('Undone: the old value is back');
      void queryClient.invalidateQueries({ queryKey: api.stockCheck.getFixes.queryKey() });
      void queryClient.invalidateQueries({ queryKey: api.stockCheck.getSummary.queryKey() });
      void queryClient.invalidateQueries({ queryKey: api.wms.admin.stock.getByProduct.queryKey() });
    },
    onError: (err) => toast.error(`Not undone: ${err.message}`),
  });

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-xl">
        <div className="border-b border-border-muted px-5 py-4">
          <SheetTitle className="text-base font-semibold">Fixed overnight</SheetTitle>
          <p className="mt-0.5 text-xs text-text-muted">
            Changes the stock checker made on its own in the last 24 hours. Nothing here changes a quantity, pack, owner,
            price or LWIN identity.
          </p>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-3">
          {isLoading ? (
            <p className="text-sm text-text-muted">Loading…</p>
          ) : lines.length === 0 ? (
            <p className="py-6 text-center text-sm text-text-muted">Nothing fixed in the last 24 hours.</p>
          ) : (
            <ul className="divide-y divide-border-muted">
              {lines.map((line) => {
                const state = stateOf(line);
                return (
                  <li key={line.id} className="flex items-start justify-between gap-3 py-2.5">
                    <div className="min-w-0 text-sm">
                      <p className="text-text-primary">{line.what}</p>
                      <p className="mt-0.5 text-xs text-text-muted">
                        <span className="line-through decoration-text-muted/50">{readable(line.field, line.before)}</span>
                        {' → '}
                        <span>{readable(line.field, line.after)}</span>
                      </p>
                      <p className={`mt-0.5 text-xs ${state.tone}`}>{state.label}</p>
                    </div>
                    {line.undoable ? (
                      <button
                        type="button"
                        disabled={undo.isPending}
                        onClick={() => undo.mutate({ id: line.id })}
                        className="h-8 flex-none rounded-lg border border-border-primary bg-surface-primary px-2.5 text-xs font-medium text-text-primary hover:bg-fill-muted disabled:opacity-50"
                      >
                        Undo
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
};

export default StockCheckFixesSheet;
