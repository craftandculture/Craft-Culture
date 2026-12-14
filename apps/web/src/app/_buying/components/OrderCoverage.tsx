'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';

import useTRPC from '@/lib/trpc/browser';

import statusTone from './statusTone';

/**
 * On a PCO or Zoho sales order: which purchase covers each waiting line,
 * and which lines nobody has bought for yet
 */
const OrderCoverage = ({ pcoId, soId }: { pcoId?: string; soId?: string }) => {
  const api = useTRPC();
  const query = useQuery({ ...api.buying.getOrderCoverage.queryOptions({ pcoId, soId }), retry: false });
  const lines = query.data?.lines ?? [];

  if (lines.length === 0) return null;

  return (
    <div className="rounded-xl border border-border-muted bg-surface-primary p-4 shadow-sm">
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-text-muted">Buying</p>
      <ul className="space-y-1.5 text-sm">
        {lines.map((line) => (
          <li key={line.itemId} className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{line.name}</span>
            {line.covering.length === 0 ? (
              <span className="rounded-full bg-orange-50 px-2 py-0.5 text-xs font-medium text-orange-700 ring-1 ring-inset ring-orange-200 dark:bg-orange-500/10 dark:text-orange-300 dark:ring-orange-900">
                Not bought yet
              </span>
            ) : (
              line.covering.map((c) => (
                <Link
                  key={c.number}
                  href={`/platform/admin/buying/${c.number}`}
                  className={`rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${statusTone[c.status]?.tone ?? ''}`}
                >
                  Covered by {c.number} · {c.bottles} btl · {statusTone[c.status]?.label}
                  {c.shipments.length ? ` · ${c.shipments.join(', ')}` : ''}
                  {c.expectedAt ? ` · ETA ${c.expectedAt}` : ''}
                </Link>
              ))
            )}
          </li>
        ))}
      </ul>
    </div>
  );
};

export default OrderCoverage;
