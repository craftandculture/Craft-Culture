'use client';

import { useQuery } from '@tanstack/react-query';

import useTRPC from '@/lib/trpc/browser';

import describePricingChange from '../utils/describePricingChange';

export interface PricingChangeListProps {
  /** One wine's history (plus the rates that reach it); omit for everything */
  lwin18?: string;
  /** Narrow to one owner's wines and rates */
  ownerId?: string | null;
  /** Days to look back */
  days?: number;
  /** Show the wine on each line (off when the list is already about one wine) */
  showWine?: boolean;
}

const SCOPE_TONE: Record<string, string> = {
  owner_rates: 'bg-amber-50 text-amber-800',
  bands: 'bg-amber-50 text-amber-800',
  bulk: 'bg-amber-50 text-amber-800',
  wine: 'bg-fill-secondary text-text-secondary',
};

/**
 * Who changed a price or a rate, when, and from what to what
 *
 * Rate changes (an owner's margins, the tiers, an Apply Margin run) are marked
 * as reaching every wine, because those are the ones that move an order's
 * prices without anyone touching the wine itself.
 */
const PricingChangeList = ({
  lwin18,
  ownerId = null,
  days = 90,
  showWine = true,
}: PricingChangeListProps) => {
  const api = useTRPC();
  const { data, isLoading } = useQuery(
    api.wms.admin.stock.pricing.getChanges.queryOptions({
      lwin18,
      ownerId,
      days,
    }),
  );

  if (isLoading) {
    return <p className="text-xs text-text-muted">Loading price history…</p>;
  }

  if (!data?.available) {
    return (
      <p className="text-xs text-text-muted">
        Price history is not available yet.
      </p>
    );
  }

  if (data.changes.length === 0) {
    return (
      <p className="text-xs italic text-text-muted">
        No price changes recorded in the last {days} days. Changes are
        recorded from 3 December 2026.
      </p>
    );
  }

  return (
    <ul className="divide-y divide-border-muted">
      {data.changes.map((entry) => {
        const { label, change } = describePricingChange(entry);
        const scopeLabel =
          entry.scope === 'owner_rates'
            ? `${entry.ownerName ?? 'Owner'} rates · all their wines`
            : entry.scope === 'bands'
              ? `${entry.ownerName ?? 'House'} tiers`
              : entry.scope === 'bulk'
                ? `Apply Margin${entry.ownerName ? ` · ${entry.ownerName}` : ''}`
                : entry.ownerName;

        return (
          <li
            key={entry.id}
            className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-1.5 text-xs"
          >
            <span className="w-32 shrink-0 tabular-nums text-text-muted">
              {new Date(entry.at).toLocaleString('en-GB', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
            <span className="w-28 shrink-0 truncate font-medium text-text-primary">
              {entry.changedBy ?? 'System'}
            </span>
            {showWine && entry.productName ? (
              <span className="min-w-0 max-w-64 truncate text-text-secondary">
                {entry.productName}
              </span>
            ) : null}
            {scopeLabel ? (
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${SCOPE_TONE[entry.scope] ?? SCOPE_TONE.wine}`}
              >
                {scopeLabel}
              </span>
            ) : null}
            <span className="text-text-secondary">{label}</span>
            <span className="tabular-nums font-semibold text-text-primary">
              {change}
            </span>
          </li>
        );
      })}
    </ul>
  );
};

export default PricingChangeList;
