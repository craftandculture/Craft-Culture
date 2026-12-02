'use client';

import { IconChevronRight, IconDownload, IconPlus, IconRefresh } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';

import useTRPC from '@/lib/trpc/browser';

import AddItemDialog from './AddItemDialog';
import LogActionDialog from './LogActionDialog';
import PaymentRow from './PaymentRow';
import PaymentTiles from './PaymentTiles';
import type { TileFilter } from './PaymentTiles';
import usePaymentMutations from '../hooks/usePaymentMutations';
import type { PaymentGroup, PaymentSection } from '../types/Board';
import buildPaymentsCsv from '../utils/buildPaymentsCsv';
import formatMoney from '../utils/formatMoney';
import shortDay from '../utils/shortDay';
import sumByCurrency from '../utils/sumByCurrency';

const SECTIONS: { key: PaymentSection; title: string; hint: string }[] = [
  { key: 'action', title: 'Needs action', hint: 'Overdue, waiting for Kevin, or chase date reached' },
  { key: 'chasing', title: 'Chasing', hint: 'Back in Needs action on the next chase date' },
  { key: 'hold', title: 'On hold', hint: 'Not delivered yet, on hold or disputed' },
  { key: 'notdue', title: 'Not yet due', hint: '' },
  { key: 'old', title: 'Old items', hint: 'Over 6 months overdue, or parked · not in the totals · clear these in Zoho' },
  { key: 'consignment', title: 'Consignment', hint: 'Due when sold · never chased · not in the totals' },
];

/** Sections folded to one line until opened */
const FOLDED: PaymentSection[] = ['notdue', 'old', 'consignment'];

const FILTER_NAMES: Record<Exclude<TileFilter, null>, string> = {
  in: 'Money in',
  overdue: 'Overdue or due now',
  out: 'Money out',
  cons: 'Consignment',
};

const minutesAgo = (iso: string | null) => (iso ? Math.round((Date.now() - Date.parse(iso)) / 60000) : null);

const agoText = (mins: number | null) => {
  if (mins === null) return 'never';
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`;
};

const sideTotals = (rows: PaymentGroup[], side: 'in' | 'out') =>
  sumByCurrency(rows.filter((r) => r.side === side))
    .map((t) => formatMoney(t.currency, t.amount, 0))
    .join(' · ');

const SectionHeading = ({ title, count, hint, danger }: { title: string; count: number; hint?: string; danger?: boolean }) => (
  <div className="flex flex-wrap items-center gap-2">
    <h2 className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">{title}</h2>
    <span
      className={`rounded-full px-1.5 py-0.5 text-[11px] font-medium ${
        danger && count ? 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300' : 'bg-surface-muted text-text-muted'
      }`}
    >
      {count}
    </span>
    {hint && <span className="text-xs text-text-muted">{hint}</span>}
  </div>
);

/**
 * Finance › Payments: who owes us, what we owe, and what needs a person
 *
 * Exception-first. Routine states are worked out from Zoho; only the rows
 * that need someone today sit in Needs action. Not yet due and consignment
 * are folded to one line each.
 */
const PaymentsClient = () => {
  const api = useTRPC();
  const { data: board, isLoading, isError, error } = useQuery(api.payments.getBoard.queryOptions());
  const { refresh } = usePaymentMutations();
  const [filter, setFilter] = useState<TileFilter>(null);
  const [open, setOpen] = useState<Partial<Record<PaymentSection, boolean>>>({});
  const [paidOpen, setPaidOpen] = useState(false);
  const [acting, setActing] = useState<{ group: PaymentGroup; mode: 'chase' | 'note' } | null>(null);
  const [adding, setAdding] = useState(false);

  const visible = (g: PaymentGroup) =>
    filter === null ||
    (filter === 'cons' && g.section === 'consignment') ||
    (filter === 'in' && g.side === 'in' && g.section !== 'consignment' && g.section !== 'old') ||
    (filter === 'out' && g.side === 'out' && g.section !== 'consignment' && g.section !== 'old') ||
    (filter === 'overdue' && g.overdue);
  const groups = (board?.groups ?? []).filter(visible);

  const exportCsv = () => {
    const blob = new Blob([buildPaymentsCsv(groups)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `payments-${board?.today ?? 'export'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const invoicesAgo = minutesAgo(board?.invoicesSyncedAt ?? null);
  const stale = invoicesAgo === null || invoicesAgo > 60;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-sm text-text-muted">
            <span>Admin</span>
            <IconChevronRight size={14} />
            <span>Finance</span>
            <IconChevronRight size={14} />
            <span className="text-text-primary">Payments</span>
          </nav>
          <h1 className="text-2xl font-semibold tracking-tight text-text-primary">Payments</h1>
          <p className={`text-sm ${stale && board ? 'text-amber-700 dark:text-amber-400' : 'text-text-muted'}`}>
            Invoices from Zoho {agoText(invoicesAgo)} · bills {agoText(minutesAgo(board?.billsSyncedAt ?? null))}
            {board ? ` · ${new Date(`${board.today}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setAdding(true)}
            disabled={!board?.ready}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-border-muted bg-surface-primary px-3.5 text-sm font-medium text-text-primary shadow-sm disabled:opacity-50"
          >
            <IconPlus size={16} /> Add item
          </button>
          <button
            type="button"
            onClick={exportCsv}
            disabled={!board}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-border-muted bg-surface-primary px-3.5 text-sm font-medium text-text-primary shadow-sm disabled:opacity-50"
          >
            <IconDownload size={16} /> Export
          </button>
          <button
            type="button"
            disabled={refresh.isPending}
            onClick={() =>
              refresh.mutate(undefined, {
                onSuccess: (r) =>
                  toast.success(
                    r.invoices === 'recent' && r.bills === 'recent'
                      ? 'Already refreshed in the last 5 minutes.'
                      : 'Refreshed from Zoho.',
                  ),
              })
            }
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-text-primary px-4 text-sm font-medium text-surface-primary disabled:opacity-50"
          >
            <IconRefresh size={16} className={refresh.isPending ? 'animate-spin' : ''} />
            {refresh.isPending ? 'Refreshing…' : 'Refresh from Zoho'}
          </button>
        </div>
      </header>

      {isError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-500/10 dark:text-red-300">
          The payments could not be loaded: {error.message}. Nothing below is a real zero.
        </div>
      )}
      {board && !board.ready && (
        <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-500/10 dark:text-amber-300">
          Statuses, notes and manual items are not available yet (the database update has not run). The amounts
          below are correct.
        </div>
      )}
      {isLoading && <div className="h-40 animate-pulse rounded-xl bg-surface-muted" />}

      {board && (
        <>
          <PaymentTiles board={board} filter={filter} onFilter={(f) => {
            setFilter(f);
            if (f === 'cons') setOpen((o) => ({ ...o, consignment: true }));
          }} />

          {filter && (
            <div className="flex items-center gap-2 text-sm text-text-muted">
              Showing <strong className="text-text-primary">{FILTER_NAMES[filter]}</strong>
              <button type="button" onClick={() => setFilter(null)} className="h-8 rounded-full border border-border-muted bg-surface-primary px-3 text-xs font-medium text-text-primary">
                Clear
              </button>
            </div>
          )}

          {SECTIONS.map((section) => {
              const rows = groups.filter((g) => g.section === section.key);
              if ((section.key !== 'action' || filter === 'cons') && !rows.length) return null;
              const collapsible = FOLDED.includes(section.key);
              const isOpen = !!open[section.key];
              const shown = !collapsible || isOpen;
              const nextDue = rows.find((r) => r.dueOn)?.dueOn;

              return (
                <section key={section.key} aria-label={section.title} className="space-y-2.5">
                  <SectionHeading title={section.title} count={rows.length} hint={section.hint} danger={section.key === 'action'} />
                  {section.key === 'action' && !rows.length && (
                    <div className="rounded-xl border border-dashed border-border-muted bg-surface-primary p-5 text-sm text-text-muted">
                      Nothing needs action.
                      {(() => {
                        const next = groups.find((g) => g.section === 'notdue' && g.dueOn);
                        return next?.dueOn ? ` Next due: ${next.name}, ${shortDay(next.dueOn)}.` : '';
                      })()}
                    </div>
                  )}
                  {collapsible && (
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpen((o) => ({ ...o, [section.key]: !isOpen }))}
                      className="flex min-h-12 w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-border-muted bg-surface-primary px-4 py-3 text-left shadow-sm"
                    >
                      <span className="text-sm font-medium tabular-nums text-text-primary">
                        {rows.length} rows
                        {section.key === 'notdue' ? (
                          <>
                            {' · '}
                            {sumByCurrency(rows).map((t) => formatMoney(t.currency, t.amount, 0)).join(' · ')}
                            {nextDue ? ` · next due ${shortDay(nextDue)}` : ''}
                          </>
                        ) : (
                          <>
                            {rows.some((r) => r.side === 'in') && ` · owed to us ${sideTotals(rows, 'in')}`}
                            {rows.some((r) => r.side === 'out') && ` · we owe ${sideTotals(rows, 'out')}`}
                          </>
                        )}
                      </span>
                      <span className="text-sm text-text-muted">{isOpen ? 'Hide' : 'Show all'}</span>
                    </button>
                  )}
                  {shown && rows.length > 0 && (
                    <div className="overflow-hidden rounded-xl border border-border-muted bg-surface-primary shadow-sm">
                      {rows.map((g) => (
                        <PaymentRow
                          key={g.key}
                          group={g}
                          today={board.today}
                          primary={section.key === 'action'}
                          onAction={(group, mode) => setActing({ group, mode })}
                        />
                      ))}
                    </div>
                  )}
                </section>
              );
            })}

          {filter === null && board.recentPayments.length > 0 && (
            <section aria-label="Paid in the last 30 days" className="space-y-2.5">
              <SectionHeading title="Paid in the last 30 days" count={board.recentPayments.length} hint="As recorded in Zoho" />
              <button
                type="button"
                aria-expanded={paidOpen}
                onClick={() => setPaidOpen(!paidOpen)}
                className="flex min-h-12 w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-border-muted bg-surface-primary px-4 py-3 text-left shadow-sm"
              >
                <span className="text-sm font-medium tabular-nums text-text-primary">
                  {(['received', 'made'] as const).map((dir) => {
                    const list = board.recentPayments.filter((p) => p.direction === dir);
                    if (!list.length) return null;
                    const totals = sumByCurrency(list).map((t) => formatMoney(t.currency, t.amount, 0)).join(' · ');
                    return (
                      <span key={dir} className="mr-3 inline-block">
                        {dir === 'received' ? 'Received' : 'Paid out'} {totals}
                      </span>
                    );
                  })}
                </span>
                <span className="text-sm text-text-muted">{paidOpen ? 'Hide' : 'Show all'}</span>
              </button>
              {paidOpen && (
                <ul className="overflow-hidden rounded-xl border border-border-muted bg-surface-primary shadow-sm">
                  {board.recentPayments.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-border-muted px-4 py-2.5 text-sm first:border-t-0">
                      <span className="min-w-0">
                        <span className="mr-2 text-text-muted tabular-nums">{shortDay(p.paidOn)}</span>
                        <span className="font-medium text-text-primary">{p.party}</span>
                        {p.documents && <span className="ml-2 text-text-muted">{p.documents}</span>}
                        {p.reference && <span className="ml-2 text-xs text-text-muted">Ref {p.reference}</span>}
                      </span>
                      <span className={`tabular-nums font-medium ${p.direction === 'received' ? 'text-emerald-700 dark:text-emerald-400' : 'text-text-primary'}`}>
                        {p.direction === 'received' ? '+' : '−'}
                        {formatMoney(p.currency, p.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}

      {acting && board && (
        <LogActionDialog group={acting.group} mode={acting.mode} today={board.today} onClose={() => setActing(null)} />
      )}
      {adding && <AddItemDialog onClose={() => setAdding(false)} />}
    </div>
  );
};

export default PaymentsClient;
