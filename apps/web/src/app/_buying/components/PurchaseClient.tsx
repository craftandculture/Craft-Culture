'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';

import useTRPC, { useTRPCClient } from '@/lib/trpc/browser';
import fileHref from '@/utils/fileHref';
import safeHref from '@/utils/safeHref';

import EffectsPanel from './EffectsPanel';
import LinePurposes from './LinePurposes';
import statusTone from './statusTone';
import ZohoTick from './ZohoTick';
import type { AllocationInput } from '../schemas/allocationSchema';

const card = 'rounded-xl border border-border-muted bg-surface-primary shadow-sm';
const pill = 'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset';
const button2 = 'rounded-lg border border-border-muted bg-surface-primary px-3 py-1.5 text-sm font-medium shadow-sm';

type Panel =
  | { kind: 'ship'; effects: string[]; refused: string | null }
  | { kind: 'bill'; effects: string[]; refused: string | null }
  | { kind: 'cancel' }
  | null;

/**
 * One purchase: why it was bought, where it is, what each line is for
 */
const PurchaseClient = ({ number }: { number: string }) => {
  const api = useTRPC();
  const trpcClient = useTRPCClient();
  const queryClient = useQueryClient();
  const query = useQuery(api.buying.getPurchase.queryOptions({ number }));
  const [why, setWhy] = useState<string | null>(null);
  const [fromNote, setFromNote] = useState<Record<string, AllocationInput[]>>({});
  const [panel, setPanel] = useState<Panel>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'air' | 'road' | 'sea_lcl' | 'sea_fcl'>('air');
  const [existing, setExisting] = useState('');

  if (query.isLoading) return <p className="text-sm text-text-muted">Loading…</p>;
  if (query.error || !query.data) return <p className="text-sm text-red-600">{query.error?.message ?? 'Not found'}</p>;

  const { purchase, suggestions, distributors, events, moves } = query.data;
  const refresh = () => queryClient.invalidateQueries({ queryKey: [['buying']] });
  const shipments = [...new Map(purchase.lines.flatMap((l) => l.shipments).map((s) => [s.shipmentId, s])).values()];
  const atCoterie = purchase.lines.some((l) => l.coterieBottles > 0);

  const run = async <T,>(work: () => Promise<T>, done?: string) => {
    setBusy(true);
    try {
      const result = await work();
      if (done) toast.success(done);
      await refresh();
      return result;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'That did not work');
      return null;
    } finally {
      setBusy(false);
    }
  };

  const update = (patch: Parameters<typeof trpcClient.buying.updatePurchase.mutate>[0]) =>
    run(() => trpcClient.buying.updatePurchase.mutate(patch), 'Saved');

  const shipTo = existing.trim() || undefined;

  const previewShip = async () => {
    const result = await run(() => trpcClient.buying.addToShipment.mutate({ purchaseId: purchase.id, shipmentNumber: shipTo, transportMode: mode }));
    if (result) setPanel({ kind: 'ship', effects: result.effects, refused: result.refused });
  };

  const confirmShip = async () => {
    const result = await run(() => trpcClient.buying.addToShipment.mutate({ purchaseId: purchase.id, shipmentNumber: shipTo, transportMode: mode, confirm: true }));
    if (result?.shipmentNumber) {
      toast.success(`On ${result.shipmentNumber}`);
      setPanel(null);
    }
  };

  const previewBill = async () => {
    const result = await run(() => trpcClient.buying.createZohoBill.mutate({ purchaseId: purchase.id }));
    if (result) setPanel({ kind: 'bill', effects: result.effects, refused: result.refused });
  };

  const suggest = async () => {
    const note = why ?? purchase.whyNote ?? '';
    if (note.trim().length < 3) {
      toast.error('Write a sentence first, e.g. "6 Brochet for Ahmed, rest stock".');
      return;
    }
    if (why !== null && why !== purchase.whyNote) await trpcClient.buying.updatePurchase.mutate({ purchaseId: purchase.id, whyNote: note });
    const result = await run(() => trpcClient.buying.suggestFromNote.mutate({ purchaseId: purchase.id, note }));
    if (result) {
      setFromNote(result.byLine as Record<string, AllocationInput[]>);
      toast.success('Suggestions are on the lines below. Accept or change each one.');
    }
  };

  const steps = [
    { label: 'Bought', done: true, at: new Date(purchase.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) },
    { label: 'Shipping', done: shipments.length > 0, at: shipments.map((s) => s.shipmentNumber).join(', ') || 'not booked yet' },
    ...(purchase.route === 'coterie' ? [{ label: 'At Coterie', done: atCoterie, at: atCoterie ? 'received' : 'from receipt' }] : []),
    { label: 'Landed RAK', done: purchase.status === 'landed', at: `${purchase.landedBottles} of ${purchase.bottles} btl` },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-text-muted">
            <Link href="/platform/admin/buying" className="hover:underline">Buying</Link> › {purchase.number}
          </p>
          <h1 className="text-2xl font-semibold tracking-tight">{purchase.supplierName} · {purchase.number}</h1>
          <p className="text-sm text-text-muted">
            {purchase.invoiceNumber ? `Invoice ${purchase.invoiceNumber}` : 'No invoice number'}
            {purchase.invoiceDate ? ` · ${purchase.invoiceDate}` : ''}
            {purchase.invoiceTotal ? ` · ${purchase.currency ?? ''} ${purchase.invoiceTotal.toLocaleString('en-GB')}` : ''}
            {' · '}<span className={`${pill} ${statusTone[purchase.status]?.tone ?? ''}`}>{statusTone[purchase.status]?.label}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {purchase.documentUrl && <a href={safeHref(fileHref(purchase.documentUrl))} target="_blank" rel="noreferrer" className={button2}>View invoice</a>}
          {purchase.zohoBillId === 'pending' && !purchase.zohoBillStale ? (
            <span className={`${pill} bg-amber-50 text-amber-700 ring-amber-200`}>Zoho bill being created</span>
          ) : purchase.zohoBillId && purchase.zohoBillId !== 'pending' ? (
            <span className={`${pill} bg-emerald-50 text-emerald-700 ring-emerald-200`}>Zoho bill {purchase.zohoBillNumber}</span>
          ) : (
            <button type="button" disabled={busy} onClick={() => void previewBill()} className={button2}>
              {purchase.zohoBillStale ? 'Retry Zoho bill' : 'Create Zoho bill'}
            </button>
          )}
          {purchase.status === 'bought' && (
            <button type="button" onClick={() => setPanel({ kind: 'cancel' })} className={button2}>Cancel purchase</button>
          )}
        </div>
      </div>

      {panel?.kind === 'bill' && (
        <EffectsPanel title="Create the bill in Zoho Books" effects={panel.effects} refused={panel.refused} busy={busy} confirmLabel="Create draft bill"
          onCancel={() => setPanel(null)}
          onConfirm={() => void run(() => trpcClient.buying.createZohoBill.mutate({ purchaseId: purchase.id, confirm: true }), 'Draft bill created in Zoho').then((r) => r && setPanel(null))} />
      )}
      {panel?.kind === 'cancel' && (
        <EffectsPanel title={`Cancel ${purchase.number}`} effects={['The purchase is marked cancelled and leaves the Buying page. Links to orders are dropped from the counts.', 'It cannot be undone; drop the invoice again to restart.']} busy={busy} confirmLabel="Cancel purchase"
          onCancel={() => setPanel(null)}
          onConfirm={() => void update({ purchaseId: purchase.id, cancel: true }).then(() => setPanel(null))} />
      )}

      {purchase.warnings.length > 0 && (
        <div className={`${card} space-y-1 border-amber-200 p-3 text-sm`}>
          {purchase.warnings.map((w) => <p key={w} className="font-medium text-amber-700 dark:text-amber-300">⚠ {w}</p>)}
        </div>
      )}

      <div className={`${card} grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4`}>
        <label className="space-y-1 text-xs text-text-muted">
          <span className="block uppercase tracking-wider">Route</span>
          <select value={purchase.route} onChange={(e) => void update({ purchaseId: purchase.id, route: e.target.value as 'coterie' | 'direct_rak' })} className="w-full rounded-md border border-border-muted bg-surface-primary px-2 py-1.5 text-sm text-text-primary">
            <option value="direct_rak">Direct to RAK</option>
            <option value="coterie">Via Coterie UK</option>
          </select>
        </label>
        <label className="space-y-1 text-xs text-text-muted">
          <span className="block uppercase tracking-wider">Expected</span>
          <input type="date" defaultValue={purchase.expectedAt ?? ''} onBlur={(e) => e.target.value !== (purchase.expectedAt ?? '') && void update({ purchaseId: purchase.id, expectedAt: e.target.value || null })} className="w-full rounded-md border border-border-muted bg-surface-primary px-2 py-1.5 text-sm text-text-primary" />
        </label>
        <label className="space-y-1 text-xs text-text-muted">
          <span className="block uppercase tracking-wider">Supplier</span>
          <input defaultValue={purchase.supplierName} onBlur={(e) => e.target.value.trim() && e.target.value !== purchase.supplierName && void update({ purchaseId: purchase.id, supplierName: e.target.value })} className="w-full rounded-md border border-border-muted bg-surface-primary px-2 py-1.5 text-sm text-text-primary" />
        </label>
        <label className="space-y-1 text-xs text-text-muted">
          <span className="block uppercase tracking-wider">Invoice number</span>
          <input defaultValue={purchase.invoiceNumber ?? ''} onBlur={(e) => e.target.value !== (purchase.invoiceNumber ?? '') && void update({ purchaseId: purchase.id, invoiceNumber: e.target.value || null })} className="w-full rounded-md border border-border-muted bg-surface-primary px-2 py-1.5 text-sm text-text-primary" />
        </label>
        <div className="space-y-1 sm:col-span-2 lg:col-span-4">
          <span className="block text-xs uppercase tracking-wider text-text-muted">Why I bought this</span>
          <div className="flex flex-wrap gap-2">
            <textarea
              value={why ?? purchase.whyNote ?? ''}
              onChange={(e) => setWhy(e.target.value)}
              onBlur={() => why !== null && why !== (purchase.whyNote ?? '') && void update({ purchaseId: purchase.id, whyNote: why })}
              placeholder='e.g. "6 Brochet for Ahmed AlEssa, Ramonet consign CD, rest replenish CD"'
              rows={2}
              className="min-w-0 flex-1 rounded-lg border border-border-muted bg-surface-primary px-3 py-2 text-sm italic"
            />
            <button type="button" disabled={busy} onClick={() => void suggest()} className={button2}>Suggest purposes</button>
          </div>
        </div>
      </div>

      <div className={`${card} grid grid-cols-2 gap-3 p-4 sm:grid-cols-4`}>
        {steps.map((step) => (
          <div key={step.label} className="flex items-start gap-2 text-sm">
            <span className={`mt-1 size-3 shrink-0 rounded-full border-2 ${step.done ? 'border-emerald-500 bg-emerald-500' : 'border-border-muted'}`} />
            <span><span className="block font-semibold">{step.label}</span><span className="text-xs text-text-muted">{step.at}</span></span>
          </div>
        ))}
      </div>

      {purchase.status !== 'landed' && purchase.status !== 'cancelled' && purchase.lines.some((l) => l.shippedBottles < l.bottles - l.shortBottles) && (
        <div className={`${card} space-y-3 p-4`}>
          <div className="flex flex-wrap items-end gap-2 text-sm">
            <span className="font-semibold">Add to shipment</span>
            <select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)} className="rounded-md border border-border-muted bg-surface-primary px-2 py-1.5 text-sm">
              <option value="air">New shipment · air</option>
              <option value="road">New shipment · road</option>
              <option value="sea_lcl">New shipment · sea LCL</option>
              <option value="sea_fcl">New shipment · sea FCL</option>
            </select>
            <input value={existing} onChange={(e) => setExisting(e.target.value)} placeholder="or existing SHP number" className="w-48 rounded-md border border-border-muted bg-surface-primary px-2 py-1.5 text-sm" />
            <button type="button" disabled={busy} onClick={() => void previewShip()} className="rounded-lg bg-text-primary px-3 py-1.5 text-sm font-medium text-surface-primary disabled:opacity-50">Add to shipment</button>
          </div>
          {panel?.kind === 'ship' && (
            <EffectsPanel title="Before the shipment is changed" effects={panel.effects} refused={panel.refused} busy={busy} confirmLabel="Add to shipment" onCancel={() => setPanel(null)} onConfirm={() => void confirmShip()} />
          )}
        </div>
      )}

      <section className="space-y-2">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">Lines · {purchase.lines.length}</h2>
        <div className={`${card} divide-y divide-border-muted px-4`}>
          {purchase.lines.map((line) => (
            <div key={line.id} className="space-y-1.5 py-3">
              <div className="flex flex-wrap justify-between gap-3 text-sm">
                <span className="min-w-0 font-medium">
                  {line.productName}{line.vintage && !line.productName.includes(String(line.vintage)) ? ` ${line.vintage}` : ''}
                  <span className="ml-2 text-xs font-normal text-text-muted">{line.lwin18 ?? 'no LWIN yet'} · {line.bottleSizeMl / 10}cl</span>
                  <ZohoTick ready={line.zohoReady} />
                </span>
                <span className="shrink-0 text-xs tabular-nums text-text-muted">
                  {line.bottles} btl{line.unitPrice != null ? ` · ${purchase.currency ?? ''} ${line.unitPrice.toFixed(2)}/btl` : ''} · {statusTone[line.status]?.label}
                  {line.shipments.map((s) => (
                    <Link key={s.shipmentId} href={`/platform/admin/logistics/shipments/${s.shipmentId}`} className="ml-1 underline">{s.shipmentNumber}</Link>
                  ))}
                </span>
              </div>
              <LinePurposes line={line} suggestions={suggestions[line.id] ?? []} distributors={distributors} fromNote={fromNote[line.id]} />
              <div className="flex flex-wrap gap-3 text-xs text-text-muted">
                {purchase.route === 'coterie' && (
                  <label className="flex items-center gap-1">At Coterie
                    <input type="number" min={0} max={line.bottles} defaultValue={line.coterieBottles}
                      onBlur={(e) => Number(e.target.value) !== line.coterieBottles && void run(() => trpcClient.buying.setLineProgress.mutate({ lineId: line.id, coterieBottles: Number(e.target.value) }), 'Saved')}
                      className="w-16 rounded border border-border-muted bg-surface-primary px-1.5 py-0.5" /> btl
                  </label>
                )}
                <label className="flex items-center gap-1">Short from supplier
                  <input type="number" min={0} max={line.bottles} defaultValue={line.shortBottles}
                    onBlur={(e) => Number(e.target.value) !== line.shortBottles && void run(() => trpcClient.buying.setLineProgress.mutate({ lineId: line.id, shortBottles: Number(e.target.value) }), 'Saved')}
                    className="w-16 rounded border border-border-muted bg-surface-primary px-1.5 py-0.5" /> btl
                </label>
              </div>
            </div>
          ))}
        </div>
      </section>

      {moves.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">Warehouse moves</h2>
          <div className={`${card} divide-y divide-border-muted`}>
            {moves.map((m) => (
              <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
                <span>{m.instruction}</span>
                {m.doneAt ? <span className="text-xs text-emerald-600">Done</span> : (
                  <button type="button" onClick={() => void run(() => trpcClient.buying.markMoveDone.mutate({ moveId: m.id }), 'Ticked off')} className="rounded-lg border border-border-muted px-2.5 py-1 text-xs font-medium">Mark done</button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">History · {events.length}</h2>
        <div className={`${card} space-y-1.5 p-4 text-sm text-text-muted`}>
          {events.map((e) => (
            <p key={e.id}>
              <span className="tabular-nums">{new Date(e.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' })}</span>
              {e.byName ? `, ${e.byName}` : ''}: {e.text}
            </p>
          ))}
        </div>
      </section>
    </div>
  );
};

export default PurchaseClient;
