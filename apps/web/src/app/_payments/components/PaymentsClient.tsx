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
];

const FILTER_NAMES: Record<Exclude<TileFilter, null>, string> = {
  in: 'Money in',
  overdue: 'Overdue or due now',
  out: 'Money out',
  cons: 'City Drinks consignment',
};

const minutesAgo = (iso: string | null) => (iso ? Math.round((Date.now() - Date.parse(iso)) / 60000) : null);

const agoText = (mins: number | null) => {
  if (mins === null) return 'never';
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`;
};

const monthLabel = (ym: string) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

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
  const [notDueOpen, setNotDueOpen] = useState(false);
  const [consOpen, setConsOpen] = useState(false);
  const [acting, setActing] = useState<{ group: PaymentGroup; mode: 'chase' | 'note' } | null>(null);
  const [adding, setAdding] = useState(false);

  const visible = (g: PaymentGroup) =>
    filter === null || (filter === 'in' && g.side === 'in') || (filter === 'out' && g.side === 'out') || (filter === 'overdue' && g.overdue);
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
            if (f === 'cons') setConsOpen(true);
          }} />

          {filter && (
            <div className="flex items-center gap-2 text-sm text-text-muted">
              Showing <strong className="text-text-primary">{FILTER_NAMES[filter]}</strong>
              <button type="button" onClick={() => setFilter(null)} className="h-8 rounded-full border border-border-muted bg-surface-primary px-3 text-xs font-medium text-text-primary">
                Clear
              </button>
            </div>
          )}

          {filter !== 'cons' &&
            SECTIONS.map((section) => {
              const rows = groups.filter((g) => g.section === section.key);
              if (section.key !== 'action' && !rows.length) return null;
              const collapsible = section.key === 'notdue';
              const shown = !collapsible || notDueOpen;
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
                      aria-expanded={notDueOpen}
                      onClick={() => setNotDueOpen(!notDueOpen)}
                      className="flex min-h-12 w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-border-muted bg-surface-primary px-4 py-3 text-left shadow-sm"
                    >
                      <span className="text-sm font-medium tabular-nums text-text-primary">
                        {rows.length} rows ·{' '}
                        {sumByCurrency(rows).map((t) => formatMoney(t.currency, t.amount, 0)).join(' · ')}
                        {nextDue ? ` · next due ${shortDay(nextDue)}` : ''}
                      </span>
                      <span className="text-sm text-text-muted">{notDueOpen ? 'Hide' : 'Show all'}</span>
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

          {(filter === null || filter === 'cons') && board.consignment.count > 0 && (
            <section aria-label="City Drinks consignment" className="space-y-2.5">
              <SectionHeading title="City Drinks consignment" count={board.consignment.count} hint="Due when sold · never chased" />
              <button
                type="button"
                aria-expanded={consOpen}
                onClick={() => setConsOpen(!consOpen)}
                className="flex min-h-12 w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-border-muted bg-surface-primary px-4 py-3 text-left shadow-sm"
              >
                <span className="text-sm font-medium tabular-nums text-text-primary">
                  {board.consignment.count} invoices ·{' '}
                  {board.consignment.totals.map((t) => formatMoney(t.currency, t.amount)).join(' · ')} · settled month-end
                  from the City Drinks sales report
                </span>
                <span className="text-sm text-text-muted">{consOpen ? 'Hide' : 'Show by month'}</span>
              </button>
              {consOpen && (
                <ul className="overflow-hidden rounded-xl border border-border-muted bg-surface-primary shadow-sm">
                  {board.consignment.months.map((m) => (
                    <li key={m.month} className="flex flex-wrap justify-between gap-2 border-t border-border-muted px-4 py-2.5 text-sm first:border-t-0">
                      <span className="text-text-primary">{monthLabel(m.month)}</span>
                      <span className="tabular-nums text-text-muted">
                        {m.count} invoices · {m.totals.map((t) => formatMoney(t.currency, t.amount)).join(' · ')}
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
