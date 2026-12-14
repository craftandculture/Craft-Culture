'use client';

import {
  IconAlertTriangle,
  IconBuildingWarehouse,
  IconCalendarDue,
  IconChecklist,
  IconPlane,
  IconShoppingCart,
  IconTag,
  IconTruckDelivery,
} from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';

import useTRPC, { useTRPCClient } from '@/lib/trpc/browser';

import InvoiceDrop from './InvoiceDrop';
import LinePurposes from './LinePurposes';
import purposeTone from './purposeTone';
import statusTone from './statusTone';
import ZohoTick from './ZohoTick';
import type { LoadedPurchase } from '../data/loadPurchases';
import describeAllocation from '../utils/describeAllocation';
import purposes from '../utils/purposes';
import type { Purpose } from '../utils/purposes';
import wineKeyOf from '../utils/wineKeyOf';

type Focus = '' | 'needs' | 'bought' | 'shipping' | 'at_coterie' | 'overdue' | 'moves' | 'tobuy';

const card = 'rounded-xl border border-border-muted bg-surface-primary shadow-sm';
const pill = 'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset';

const daysSince = (date: Date | string) => Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 86_400_000));

/** What a purchase's bottles are for, as one row of pills */
const Summary = ({ purchase }: { purchase: LoadedPurchase }) => {
  const groups = new Map<string, { purpose: string; bottles: number }>();
  for (const line of purchase.lines) {
    for (const a of line.allocations) {
      const label = a.purpose === 'private_client' ? (a.clientName ?? a.pcoNumber ?? 'Private client') : describeAllocation({ ...a, pcoNumber: null, soNumber: null, orderRef: null, clientName: null });
      const now = groups.get(label) ?? { purpose: a.purpose, bottles: 0 };
      now.bottles += a.bottles;
      groups.set(label, now);
    }
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {[...groups].map(([label, g]) => (
        <span key={label} className={`${pill} ${purposeTone[g.purpose] ?? ''}`}>
          {g.bottles} {label}
        </span>
      ))}
      {purchase.untagged > 0 && (
        <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
          {purchase.untagged} btl need a purpose
        </span>
      )}
    </div>
  );
};

/**
 * Buying: what we bought, why, and where it is (Kevin, 14 Dec 2026)
 *
 * Exception-first: counts that filter, the lines that need a decision, the
 * warehouse moves to do, then one card per purchase on the way and the
 * orders still waiting for wine nobody has bought.
 */
const BuyingClient = () => {
  const api = useTRPC();
  const trpcClient = useTRPCClient();
  const queryClient = useQueryClient();
  const [focus, setFocus] = useState<Focus>('');
  const [open, setOpen] = useState<string | null>(null);
  const [showLanded, setShowLanded] = useState(false);
  const board = useQuery({ ...api.buying.getBoard.queryOptions(), refetchInterval: 60_000 });

  if (board.isLoading) return <p className="text-sm text-text-muted">Loading…</p>;
  if (board.error) return <p className="text-sm text-red-600">{board.error.message}</p>;
  if (!board.data?.ready) {
    return <p className="text-sm text-text-muted">Buying is being set up on this database. It will be ready after the next deploy.</p>;
  }

  const { purchases, toBuy, distributors, moves, counts } = board.data;
  const live = purchases.filter((p) => p.status !== 'landed' && p.status !== 'cancelled');
  const landed = purchases.filter((p) => p.status === 'landed');
  const needs = purchases.filter((p) => p.status !== 'cancelled' && p.untagged > 0);
  const suggestionsFor = (lwin18: string | null, vintage: number | null) => {
    const key = wineKeyOf(lwin18, vintage);
    return key ? toBuy.filter((d) => d.key === key) : [];
  };

  const tiles: { key: Focus; label: string; sub: string; n: number; icon: typeof IconTag; tone: string; value: string }[] = [
    { key: 'needs', label: 'Needs a purpose', sub: 'Laraine’s queue', n: counts.needsPurpose, icon: IconTag, tone: 'border-red-100 from-red-50/50 dark:border-red-900/50 dark:from-red-500/10', value: 'text-red-600' },
    { key: 'bought', label: 'Bought', sub: 'Not shipped yet', n: counts.bought, icon: IconShoppingCart, tone: 'border-slate-200 from-slate-50/60 dark:border-slate-700 dark:from-slate-500/10', value: '' },
    { key: 'shipping', label: 'Shipping', sub: 'On a shipment', n: counts.shipping, icon: IconPlane, tone: 'border-blue-100 from-blue-50/50 dark:border-blue-900/50 dark:from-blue-500/10', value: 'text-blue-600' },
    { key: 'at_coterie', label: 'At Coterie', sub: 'In UK bond', n: counts.atCoterie, icon: IconBuildingWarehouse, tone: 'border-violet-100 from-violet-50/50 dark:border-violet-900/50 dark:from-violet-500/10', value: 'text-violet-600' },
    { key: 'overdue', label: 'Overdue', sub: 'Past expected date', n: counts.overdue, icon: IconCalendarDue, tone: 'border-amber-100 from-amber-50/50 dark:border-amber-900/50 dark:from-amber-500/10', value: 'text-amber-600' },
    { key: 'moves', label: 'Landed, to action', sub: 'Warehouse moves', n: counts.toAction, icon: IconChecklist, tone: 'border-emerald-100 from-emerald-50/50 dark:border-emerald-900/50 dark:from-emerald-500/10', value: 'text-emerald-600' },
    { key: 'tobuy', label: 'To buy', sub: 'Orders with nothing bought', n: counts.toBuy, icon: IconTruckDelivery, tone: 'border-orange-100 from-orange-50/50 dark:border-orange-900/50 dark:from-orange-500/10', value: 'text-orange-600' },
  ];

  const shown = live.filter((p) =>
    !focus || focus === 'needs' || focus === 'moves' || focus === 'tobuy'
      ? true
      : focus === 'overdue'
        ? p.overdue
        : p.status === focus,
  );

  const markDone = async (moveId: string) => {
    await trpcClient.buying.markMoveDone.mutate({ moveId });
    toast.success('Move ticked off');
    void queryClient.invalidateQueries({ queryKey: [['buying']] });
  };

  return (
    <div className="space-y-5">
      <InvoiceDrop />

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
        {tiles.map((tile) => {
          const Icon = tile.icon;
          const active = focus === tile.key;
          return (
            <button
              key={tile.key}
              type="button"
              onClick={() => setFocus(active ? '' : tile.key)}
              className={`rounded-xl border bg-gradient-to-b to-transparent px-3 py-2.5 text-center shadow-sm transition hover:-translate-y-px hover:shadow-md ${tile.tone} ${active ? 'ring-2 ring-text-primary ring-offset-1 ring-offset-surface-primary' : ''}`}
            >
              <span className="mx-auto mb-1 flex size-6 items-center justify-center rounded-md bg-surface-secondary text-text-muted">
                <Icon size={13} />
              </span>
              <span className={`block text-lg font-bold leading-tight tabular-nums ${tile.n ? tile.value : 'text-text-muted'}`}>{tile.n}</span>
              <span className="block text-[11px] text-text-muted">{tile.label}</span>
              <span className="block text-[10px] text-text-muted/80">{tile.sub}</span>
            </button>
          );
        })}
      </div>

      {(!focus || focus === 'moves') && moves.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">Warehouse moves to do · {moves.length}</h2>
          <div className={`${card} divide-y divide-border-muted`}>
            {moves.map((move) => (
              <div key={move.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                <span className="min-w-0">
                  <Link href={`/platform/admin/buying/${move.number}`} className="mr-2 font-medium underline-offset-2 hover:underline">{move.number}</Link>
                  {move.instruction}
                </span>
                <button type="button" onClick={() => void markDone(move.id)} className="rounded-lg border border-border-muted bg-surface-primary px-2.5 py-1 text-xs font-medium shadow-sm">
                  Mark done
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {(!focus || focus === 'needs') && needs.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">Needs a decision · {needs.reduce((s, p) => s + p.lines.filter((l) => l.untagged > 0).length, 0)} lines</h2>
          {needs.map((p) => (
            <div key={p.id} className={`${card} space-y-2 p-4`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm">
                  <span className="font-semibold">{p.supplierName}</span>
                  <span className="text-text-muted"> · {p.number}{p.invoiceNumber ? ` · ${p.invoiceNumber}` : ''}</span>
                </p>
                <Link href={`/platform/admin/buying/${p.number}`} className="text-xs font-medium underline underline-offset-2">Open purchase</Link>
              </div>
              {p.whyNote && <p className="rounded-r-lg border-l-2 border-border-muted bg-surface-secondary/60 px-3 py-1.5 text-xs italic">{p.whyNote}</p>}
              <div className="divide-y divide-border-muted">
                {p.lines.filter((l) => l.untagged > 0).map((line) => (
                  <div key={line.id} className="space-y-1.5 py-2">
                    <div className="flex justify-between gap-3 text-sm">
                      <span className="font-medium">{line.productName}{line.vintage && !line.productName.includes(String(line.vintage)) ? ` ${line.vintage}` : ''}</span>
                      <span className="shrink-0 tabular-nums text-text-muted">{line.bottles} btl</span>
                    </div>
                    <LinePurposes line={line} suggestions={suggestionsFor(line.lwin18, line.vintage)} distributors={distributors} />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </section>
      )}

      {focus !== 'tobuy' && focus !== 'moves' && focus !== 'needs' && (
        <section className="space-y-2">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">On the way · {shown.length}</h2>
          {shown.length === 0 && <p className={`${card} p-4 text-sm text-text-muted`}>Nothing here. Drop a supplier invoice above to start.</p>}
          {shown.map((p) => (
            <div key={p.id} className={`${card} space-y-2.5 p-4`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <Link href={`/platform/admin/buying/${p.number}`} className="font-semibold hover:underline">{p.supplierName}</Link>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
                    <span>{p.number}</span>
                    {p.invoiceNumber && <span>Invoice {p.invoiceNumber}</span>}
                    <span>Bought {daysSince(p.createdAt)} days ago</span>
                    <span className={`${pill} bg-surface-secondary text-text-muted ring-border-muted`}>{p.route === 'coterie' ? 'Coterie UK' : 'Direct RAK'}</span>
                    <span className={`${pill} ${statusTone[p.status]?.tone ?? ''}`}>{statusTone[p.status]?.label}</span>
                    {[...new Set(p.lines.flatMap((l) => l.shipments.map((s) => s.shipmentNumber)))].map((n) => <span key={n}>{n}</span>)}
                    {p.overdue && <span className="font-semibold text-amber-600"><IconAlertTriangle size={12} className="inline" /> Expected {p.expectedAt}</span>}
                  </div>
                </div>
                <div className="flex min-w-[200px] flex-1 items-center gap-2 text-xs tabular-nums text-text-muted sm:max-w-xs">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-secondary">
                    <div className="h-full rounded-full bg-emerald-500" style={{ width: `${p.bottles ? Math.round((p.landedBottles / p.bottles) * 100) : 0}%` }} />
                  </div>
                  {p.landedBottles} of {p.bottles} btl landed
                </div>
              </div>
              {p.warnings.length > 0 && p.warnings.map((w) => <p key={w} className="text-xs font-medium text-amber-700 dark:text-amber-300">⚠ {w}</p>)}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Summary purchase={p} />
                <button type="button" onClick={() => setOpen(open === p.id ? null : p.id)} className="text-xs font-medium underline underline-offset-2">
                  {open === p.id ? 'Hide lines' : 'Show lines'}
                </button>
              </div>
              {open === p.id && (
                <div className="divide-y divide-border-muted border-t border-border-muted">
                  {p.lines.map((line) => (
                    <div key={line.id} className="space-y-1.5 py-2">
                      <div className="flex justify-between gap-3 text-sm">
                        <span className="font-medium">{line.productName}{line.vintage && !line.productName.includes(String(line.vintage)) ? ` ${line.vintage}` : ''}</span>
                        <span className="shrink-0 tabular-nums text-text-muted">{line.landedBottles}/{line.bottles} btl · {statusTone[line.status]?.label} <ZohoTick ready={line.zohoReady} /></span>
                      </div>
                      <LinePurposes line={line} suggestions={suggestionsFor(line.lwin18, line.vintage)} distributors={distributors} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      {(!focus || focus === 'tobuy') && toBuy.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">To buy: waiting, nothing bought · {toBuy.length}</h2>
          <div className={`${card} divide-y divide-border-muted`}>
            {(focus === 'tobuy' ? toBuy : toBuy.slice(0, 12)).map((d) => (
              <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
                <span className="min-w-0">
                  <span className={`${pill} mr-2 ${purposeTone[d.purpose] ?? ''}`}>{purposes[d.purpose as Purpose].label}</span>
                  <span className="font-medium">{d.wine}</span>
                  <span className="text-text-muted"> · {[d.pcoNumber ?? d.soNumber, d.clientName ?? d.distributorName].filter(Boolean).join(' · ')}</span>
                </span>
                <span className="tabular-nums text-text-muted">{d.bottles - d.covered} btl{d.covered ? ` (${d.covered} bought)` : ''}</span>
              </div>
            ))}
            {focus !== 'tobuy' && toBuy.length > 12 && (
              <button type="button" onClick={() => setFocus('tobuy')} className="w-full px-4 py-2 text-left text-xs font-medium underline underline-offset-2">
                Show all {toBuy.length}
              </button>
            )}
          </div>
        </section>
      )}

      {!focus && landed.length > 0 && (
        <section className={`${card} p-4 text-sm`}>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">
              <span className="font-semibold text-text-primary">Landed in the last 30 days:</span> {landed.length} purchases · {landed.reduce((s, p) => s + p.bottles, 0)} bottles
            </span>
            <button type="button" onClick={() => setShowLanded(!showLanded)} className="text-xs font-medium underline underline-offset-2">
              {showLanded ? 'Hide' : 'Show'}
            </button>
          </div>
          {showLanded && (
            <ul className="mt-2 space-y-1">
              {landed.map((p) => (
                <li key={p.id}>
                  <Link href={`/platform/admin/buying/${p.number}`} className="underline-offset-2 hover:underline">{p.number}</Link>
                  <span className="text-text-muted"> · {p.supplierName} · {p.bottles} btl</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
};

export default BuyingClient;
