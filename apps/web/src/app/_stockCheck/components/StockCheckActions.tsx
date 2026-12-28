'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';

import useTRPC, { useTRPCClient } from '@/lib/trpc/browser';

import type { StockCheckQueueItem } from '../types/StockCheckQueue';

export interface StockCheckActionsProps {
  item: StockCheckQueueItem;
  /** Called once an action has put the problem right, with what was done */
  onFixed: (reason: string) => void;
}

const primary =
  'h-9 rounded-lg border border-text-primary bg-text-primary px-3 text-sm font-medium text-surface-primary disabled:opacity-50';
const secondary =
  'flex h-9 items-center rounded-lg border border-border-primary bg-surface-primary px-3 text-sm font-medium text-text-primary hover:bg-fill-muted disabled:opacity-50';
const field =
  'h-9 min-w-0 flex-1 rounded-lg border border-border-primary bg-surface-primary px-2.5 text-sm';

/**
 * The buttons on a review card
 *
 * Each calls the staff action that already does the job on Stock Explorer —
 * Fix pack, Update BOE, Set wine details, hold for the owner — or opens the
 * screen where it is done. Nothing here writes on its own account.
 *
 * @example
 *   <StockCheckActions item={finding} onFixed={(reason) => dismiss(reason)} />
 */
const StockCheckActions = ({ item, onFixed }: StockCheckActionsProps) => {
  const api = useTRPC();
  const trpcClient = useTRPCClient();
  const queryClient = useQueryClient();
  const [boe, setBoe] = useState('');
  const [region, setRegion] = useState('');
  const [country, setCountry] = useState('');

  const refreshStock = () =>
    void queryClient.invalidateQueries({ queryKey: api.wms.admin.stock.getByProduct.queryKey() });

  const correctPack = useMutation({
    ...api.wms.admin.stock.correctPackConfig.mutationOptions(),
    onSuccess: (_data, variables) => {
      refreshStock();
      toast.success('Pack corrected. Reprint the case labels if they were reissued.');
      onFixed(`Fixed from review: pack set to ${variables.newCaseConfig}×`);
    },
    onError: (err) => toast.error(`Pack not corrected: ${err.message}`),
  });

  const updateBoe = useMutation({
    mutationFn: (input: { stockId: string; reExportBoeNumber: string }) =>
      trpcClient.wms.admin.stock.updateBoe.mutate(input),
    onSuccess: (_data, variables) => {
      refreshStock();
      toast.success('BOE saved');
      onFixed(`Fixed from review: BOE ${variables.reExportBoeNumber}`);
    },
    onError: (err) => toast.error(`BOE not saved: ${err.message}`),
  });

  const setWineDetails = useMutation({
    ...api.wms.admin.stock.setWineDetails.mutationOptions(),
    onSuccess: () => {
      refreshStock();
      toast.success('Wine details saved');
      onFixed('Fixed from review: wine details set');
    },
    onError: (err) => toast.error(`Details not saved: ${err.message}`),
  });

  const holdForOwner = useMutation({
    ...api.wms.admin.ownership.setForSale.mutationOptions(),
    onSuccess: () => {
      refreshStock();
      toast.success('Held for the owner: off the price list');
      onFixed('Fixed from review: held for the owner');
    },
    onError: (err) => toast.error(`Not changed: ${err.message}`),
  });

  const busy =
    correctPack.isPending || updateBoe.isPending || setWineDetails.isPending || holdForOwner.isPending;

  return (
    <div className="flex flex-wrap items-start gap-2">
      {item.actions.map((action, index) => {
        const key = `${action.kind}-${index}`;

        switch (action.kind) {
          case 'fixPack':
            return (
              <button
                key={key}
                type="button"
                disabled={busy}
                className={index === 0 ? primary : secondary}
                onClick={() =>
                  correctPack.mutate({
                    stockId: action.stockId,
                    newCaseConfig: action.caseConfig,
                    reason: action.reason,
                  })
                }
              >
                {action.label}
              </button>
            );
          case 'setBoe':
            return (
              <form
                key={key}
                className="flex w-full gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (boe.trim()) updateBoe.mutate({ stockId: action.stockId, reExportBoeNumber: boe.trim() });
                }}
              >
                <input
                  className={field}
                  value={boe}
                  onChange={(event) => setBoe(event.target.value)}
                  placeholder="Re-export BOE number"
                  aria-label="Re-export BOE number"
                />
                <button type="submit" disabled={busy || !boe.trim()} className={primary}>
                  Update BOE
                </button>
              </form>
            );
          case 'setWineDetails':
            return (
              <form
                key={key}
                className="flex w-full flex-wrap gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!region.trim() && !country.trim()) return;
                  setWineDetails.mutate({
                    lwin18: action.lwin18,
                    region: region.trim() || undefined,
                    country: country.trim() || undefined,
                  });
                }}
              >
                <input
                  className={field}
                  value={region}
                  onChange={(event) => setRegion(event.target.value)}
                  placeholder="Region"
                  aria-label="Region"
                />
                <input
                  className={field}
                  value={country}
                  onChange={(event) => setCountry(event.target.value)}
                  placeholder="Country"
                  aria-label="Country"
                />
                <button type="submit" disabled={busy || (!region.trim() && !country.trim())} className={primary}>
                  Set wine details
                </button>
              </form>
            );
          case 'holdForOwner':
            return (
              <button
                key={key}
                type="button"
                disabled={busy}
                className={primary}
                onClick={() => holdForOwner.mutate({ stockId: action.stockId, forSale: false })}
              >
                Hold for the owner
              </button>
            );
          case 'link':
            return (
              <Link key={key} href={action.href} className={secondary}>
                {action.label}
              </Link>
            );
          default:
            return null;
        }
      })}
    </div>
  );
};

export default StockCheckActions;
