'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import useTRPC from '@/lib/trpc/browser';

import type { MarginRow } from '../utils/buildMarginReport';

const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const pct = (n: number | null) => (n == null ? 'No cost' : `${n.toFixed(1)}%`);

/** Margin tone: red under cost, amber thin, plain otherwise */
const marginTone = (n: number | null) =>
  n == null ? 'text-text-muted' : n < 0 ? 'text-text-danger font-semibold' : n < 5 ? 'text-text-warning' : '';

const Section = ({ title, hint, children }: React.PropsWithChildren<{ title: string; hint?: string }>) => (
  <section className="space-y-2">
    <div>
      <h2 className="text-sm font-semibold text-text-primary">{title}</h2>
      {hint ? <p className="text-xs text-text-muted">{hint}</p> : null}
    </div>
    {children}
  </section>
);

const Table = ({ head, children }: React.PropsWithChildren<{ head: string[] }>) => (
  <div className="overflow-x-auto rounded-lg border border-border-muted">
    <table className="w-full min-w-[560px] text-sm">
      <thead className="bg-fill-muted/40 text-xs text-text-muted">
        <tr>
          {head.map((h, i) => (
            <th key={h} className={`px-3 py-2 font-medium ${i === 0 ? 'text-left' : 'text-right'}`}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-border-muted tabular-nums">{children}</tbody>
    </table>
  </div>
);

const MarginRows = ({ rows }: { rows: MarginRow[] }) => (
  <>
    {rows.map((row) => (
      <tr key={row.key}>
        <td className="px-3 py-2 text-left">{row.label}</td>
        <td className="px-3 py-2 text-right">{usd(row.revenueUsd)}</td>
        <td className="px-3 py-2 text-right">{usd(row.costUsd)}</td>
        <td className={`px-3 py-2 text-right ${marginTone(row.marginPct)}`}>{pct(row.marginPct)}</td>
        <td className="px-3 py-2 text-right text-text-muted">
          {row.noCostLines ? `${row.noCostLines} of ${row.lines}` : '—'}
        </td>
      </tr>
    ))}
  </>
);

const MARGIN_HEAD = ['', 'Revenue', 'Landed cost', 'Margin', 'Lines with no cost'];

/**
 * Finance › Margins & Ageing
 *
 * Exception first: the customers on the thinnest margin, invoices sold under
 * cost and the oldest wine for sale lead; the full tables follow.
 */
const MarginsClient = () => {
  const api = useTRPC();
  const [months, setMonths] = useState(6);
  const [allInvoices, setAllInvoices] = useState(false);

  const { data, isLoading, error } = useQuery(api.margins.getReport.queryOptions({ months }));

  if (error) return <p className="text-sm text-text-danger">{error.message}</p>;

  const margin = data?.margin;
  const ageing = data?.ageing;

  const thinCustomers = (margin?.customers ?? [])
    .filter((c) => c.marginPct != null && c.costedRevenueUsd >= 1000)
    .sort((a, b) => (a.marginPct ?? 0) - (b.marginPct ?? 0))
    .slice(0, 5);
  const underCost = (margin?.invoices ?? []).filter((i) => i.marginPct != null && i.marginPct < 0).slice(0, 10);
  const oldest = (ageing?.oldestForSale ?? []).slice(0, 10);
  const invoices = allInvoices ? (margin?.invoices ?? []) : (margin?.invoices ?? []).slice(0, 50);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-text-primary">Margins &amp; Ageing</h1>
          <p className="text-sm text-text-muted">
            Invoice margin at today&apos;s landed cost per bottle, and how long each owner&apos;s stock has sat.
          </p>
        </div>
        <div className="flex gap-1" role="group" aria-label="Invoice period">
          {[3, 6, 12].map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={months === m}
              onClick={() => setMonths(m)}
              className={`h-9 rounded-lg px-3 text-sm font-medium ring-1 ring-inset ${
                months === m
                  ? 'bg-text-primary text-surface-primary ring-text-primary'
                  : 'text-text-primary ring-border-muted hover:bg-fill-muted/50'
              }`}
            >
              {m} months
            </button>
          ))}
        </div>
      </div>

      {isLoading || !margin || !ageing ? (
        <p className="text-sm text-text-muted">Loading…</p>
      ) : (
        <>
          <div className="grid gap-2 sm:grid-cols-3">
            <div className="rounded-lg border border-border-muted px-3 py-2">
              <p className="text-xs text-text-muted">Margin, last {months} months</p>
              <p className={`text-lg font-bold tabular-nums ${marginTone(margin.total.marginPct)}`}>
                {pct(margin.total.marginPct)}
              </p>
              <p className="text-xs text-text-muted tabular-nums">
                {usd(margin.total.costedRevenueUsd)} costed of {usd(margin.total.revenueUsd)} invoiced
              </p>
            </div>
            <div className="rounded-lg border border-border-muted px-3 py-2">
              <p className="text-xs text-text-muted">Invoices under cost</p>
              <p className={`text-lg font-bold tabular-nums ${underCost.length ? 'text-text-danger' : ''}`}>
                {(margin.invoices ?? []).filter((i) => i.marginPct != null && i.marginPct < 0).length}
              </p>
              <p className="text-xs text-text-muted">{margin.total.noCostLines} lines with no cost</p>
            </div>
            <div className="rounded-lg border border-border-muted px-3 py-2">
              <p className="text-xs text-text-muted">Stock 180+ days, landed</p>
              <p className="text-lg font-bold tabular-nums">
                {usd(ageing.owners.reduce((s, o) => s + o.buckets.d180.valueUsd, 0))}
              </p>
              <p className="text-xs text-text-muted tabular-nums">
                {ageing.owners.reduce((s, o) => s + o.buckets.d180.bottles, 0).toLocaleString('en-US')} bottles
              </p>
            </div>
          </div>

          <Section title="Needs attention">
            <div className="grid gap-4 lg:grid-cols-3">
              <div className="space-y-1">
                <p className="text-xs font-medium text-text-muted">Thinnest margin (customers over $1,000)</p>
                {thinCustomers.length ? (
                  thinCustomers.map((c) => (
                    <p key={c.key} className="flex justify-between gap-2 text-sm">
                      <span className="truncate">{c.label}</span>
                      <span className={`tabular-nums ${marginTone(c.marginPct)}`}>{pct(c.marginPct)}</span>
                    </p>
                  ))
                ) : (
                  <p className="text-sm text-text-muted">None</p>
                )}
              </div>
              <div className="space-y-1">
                <p className="text-xs font-medium text-text-muted">Invoices under landed cost</p>
                {underCost.length ? (
                  underCost.map((i) => (
                    <p key={i.key} className="flex justify-between gap-2 text-sm">
                      <span className="truncate">
                        {i.key} · {i.customer}
                      </span>
                      <span className={`tabular-nums ${marginTone(i.marginPct)}`}>{pct(i.marginPct)}</span>
                    </p>
                  ))
                ) : (
                  <p className="text-sm text-text-muted">None</p>
                )}
              </div>
              <div className="space-y-1">
                <p className="text-xs font-medium text-text-muted">Oldest wine for sale (180+ days)</p>
                {oldest.length ? (
                  oldest.map((o) => (
                    <p key={`${o.ownerName}-${o.lwin18}`} className="flex justify-between gap-2 text-sm">
                      <span className="truncate">
                        {o.productName} · {o.ownerName}
                      </span>
                      <span className="shrink-0 tabular-nums text-text-muted">
                        {o.days}d · {usd(o.valueUsd)}
                      </span>
                    </p>
                  ))
                ) : (
                  <p className="text-sm text-text-muted">None</p>
                )}
              </div>
            </div>
          </Section>

          <Section title="By month">
            <Table head={MARGIN_HEAD}>
              <MarginRows rows={margin.months} />
            </Table>
          </Section>

          <Section title="By customer">
            <Table head={MARGIN_HEAD}>
              <MarginRows rows={margin.customers} />
            </Table>
          </Section>

          <Section title="By invoice" hint={`${margin.invoices.length} invoices, newest first`}>
            <Table head={['Invoice', 'Date', 'Customer', 'Revenue', 'Landed cost', 'Margin', 'Lines with no cost']}>
              {invoices.map((row) => (
                <tr key={row.key}>
                  <td className="px-3 py-2 text-left">{row.key}</td>
                  <td className="px-3 py-2 text-right">{row.date}</td>
                  <td className="max-w-48 truncate px-3 py-2 text-right">{row.customer}</td>
                  <td className="px-3 py-2 text-right">{usd(row.revenueUsd)}</td>
                  <td className="px-3 py-2 text-right">{usd(row.costUsd)}</td>
                  <td className={`px-3 py-2 text-right ${marginTone(row.marginPct)}`}>{pct(row.marginPct)}</td>
                  <td className="px-3 py-2 text-right text-text-muted">
                    {row.noCostLines ? `${row.noCostLines} of ${row.lines}` : '—'}
                  </td>
                </tr>
              ))}
            </Table>
            {!allInvoices && margin.invoices.length > 50 ? (
              <button
                type="button"
                onClick={() => setAllInvoices(true)}
                className="text-sm font-medium text-text-primary underline"
              >
                Show all {margin.invoices.length}
              </button>
            ) : null}
          </Section>

          <Section
            title="Stock ageing by owner"
            hint="Bottles on the shelf and their landed value by days since received. Sell-through: bottles picked in the last 90 days over those plus what is left."
          >
            <Table head={['Owner', '0–90 days', '90–180 days', '180+ days', 'Landed value', 'Sold 90 days', 'Sell-through']}>
              {ageing.owners.map((o) => (
                <tr key={o.ownerId ?? o.ownerName}>
                  <td className="px-3 py-2 text-left">
                    {o.ownerName}
                    {o.noCostBottles ? (
                      <span className="block text-xs text-text-muted">{o.noCostBottles} btl with no cost</span>
                    ) : null}
                  </td>
                  {(['d0_90', 'd90_180', 'd180'] as const).map((b) => (
                    <td key={b} className="px-3 py-2 text-right">
                      {o.buckets[b].bottles ? (
                        <>
                          {o.buckets[b].bottles.toLocaleString('en-US')} btl
                          <span className="block text-xs text-text-muted">{usd(o.buckets[b].valueUsd)}</span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                  ))}
                  <td className="px-3 py-2 text-right">{usd(o.valueUsd)}</td>
                  <td className="px-3 py-2 text-right">{o.sold90.toLocaleString('en-US')}</td>
                  <td className="px-3 py-2 text-right">
                    {o.sellThrough == null ? '—' : `${Math.round(o.sellThrough * 100)}%`}
                  </td>
                </tr>
              ))}
            </Table>
          </Section>

          <p className="text-xs text-text-muted">
            Cost is each wine&apos;s landed cost per bottle today (Pricing Manager: import + logistics + transfer +
            override), not the cost of the exact bottles sold. Lines whose code is not an LWIN, or whose wine has no
            cost, show as no cost and are left out of the margin.
            {margin.otherCurrencyLines ? ` ${margin.otherCurrencyLines} lines in non-pegged currencies are left out.` : ''}
            {data.linesCapped ? ' Only the first 20,000 invoice lines were read.' : ''}
          </p>
        </>
      )}
    </div>
  );
};

export default MarginsClient;
