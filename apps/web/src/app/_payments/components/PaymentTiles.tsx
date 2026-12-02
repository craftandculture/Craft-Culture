'use client';

import { IconAlertTriangle, IconArrowDownLeft, IconArrowUpRight, IconPackage } from '@tabler/icons-react';

import type { MoneyTotal } from '../types/Board';
import type { PaymentsBoard } from '../types/PaymentsBoard';
import formatMoney from '../utils/formatMoney';

export type TileFilter = 'in' | 'overdue' | 'out' | 'cons' | null;

export interface PaymentTilesProps {
  board: PaymentsBoard;
  filter: TileFilter;
  onFilter: (f: TileFilter) => void;
}

const Amounts = ({ totals, tone }: { totals: MoneyTotal[]; tone?: string }) =>
  totals.length ? (
    <>
      {totals.map((t) => (
        <span key={t.currency} className={`block text-lg font-bold leading-tight tabular-nums ${tone ?? ''}`}>
          {formatMoney(t.currency, t.amount, 0)}
        </span>
      ))}
    </>
  ) : (
    <span className="block text-lg font-bold leading-tight text-text-muted">Nothing</span>
  );

/**
 * The four Payments tiles, in the Stock Explorer style
 *
 * Each is also a filter: press it to show only those rows, press again to
 * clear. Totals are per currency; currencies are never added together.
 */
const PaymentTiles = ({ board, filter, onFilter }: PaymentTilesProps) => {
  const { tiles, consignment } = board;
  const tileList = [
    {
      key: 'in' as const,
      label: 'Money in',
      sub: `${tiles.moneyIn.groups} rows · ${tiles.moneyIn.parties} customers · excl. consignment and old items`,
      icon: IconArrowDownLeft,
      tone: 'border-slate-200 from-slate-50/60 dark:border-slate-700 dark:from-slate-500/10',
      iconTone: 'bg-slate-100 text-slate-500 dark:bg-slate-500/20',
      totals: tiles.moneyIn.totals,
      valueTone: undefined,
    },
    {
      key: 'overdue' as const,
      label: 'Overdue or due now',
      sub: `${tiles.overdue.parties} customers`,
      icon: IconAlertTriangle,
      tone: 'border-red-100 from-red-50/50 dark:border-red-900/50 dark:from-red-500/10',
      iconTone: 'bg-red-100/70 text-red-500 dark:bg-red-500/20',
      totals: tiles.overdue.totals,
      valueTone: 'text-red-600',
    },
    {
      key: 'out' as const,
      label: 'Money out',
      sub: `${tiles.moneyOut.items} rows · ${tiles.moneyOut.waitingKevin} waiting for Kevin`,
      icon: IconArrowUpRight,
      tone: 'border-amber-100 from-amber-50/50 dark:border-amber-900/50 dark:from-amber-500/10',
      iconTone: 'bg-amber-100/70 text-amber-600 dark:bg-amber-500/20',
      totals: tiles.moneyOut.totals,
      valueTone: 'text-amber-700 dark:text-amber-400',
    },
    {
      key: 'cons' as const,
      label: 'Consignment · due when sold',
      sub: [
        consignment.in.count ? `${consignment.in.count} invoices owed to us` : null,
        consignment.out.count ? `we owe ${consignment.out.totals.map((t) => formatMoney(t.currency, t.amount, 0)).join(' · ')}` : null,
      ]
        .filter(Boolean)
        .join(' · ') || 'Never chased',
      icon: IconPackage,
      tone: 'border-violet-100 from-violet-50/50 dark:border-violet-900/50 dark:from-violet-500/10',
      iconTone: 'bg-violet-100/70 text-violet-500 dark:bg-violet-500/20',
      totals: consignment.in.totals,
      valueTone: undefined,
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
      {tileList.map((tile) => {
        const active = filter === tile.key;
        const Icon = tile.icon;
        return (
          <button
            key={tile.key}
            type="button"
            aria-pressed={active}
            onClick={() => onFilter(active ? null : tile.key)}
            className={`rounded-xl border bg-gradient-to-b to-transparent px-4 py-3 text-left shadow-sm transition hover:-translate-y-px hover:shadow-md ${tile.tone} ${
              active ? 'ring-2 ring-text-primary ring-offset-1 ring-offset-surface-primary' : ''
            }`}
          >
            <span className="mb-1.5 flex items-center gap-2">
              <span className={`flex size-6 items-center justify-center rounded-md ${tile.iconTone}`}>
                <Icon size={13} />
              </span>
              <span className="text-[11px] font-medium text-text-muted">{tile.label}</span>
            </span>
            <Amounts totals={tile.totals} tone={tile.valueTone} />
            <span className="mt-1 block text-[10px] text-text-muted/80">{tile.sub}</span>
          </button>
        );
      })}
    </div>
  );
};

export default PaymentTiles;
