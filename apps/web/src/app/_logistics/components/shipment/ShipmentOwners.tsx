'use client';

import { useMutation } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import Button from '@/app/_ui/components/Button/Button';
import Dialog from '@/app/_ui/components/Dialog/Dialog';
import DialogBody from '@/app/_ui/components/Dialog/DialogBody';
import DialogContent from '@/app/_ui/components/Dialog/DialogContent';
import DialogDescription from '@/app/_ui/components/Dialog/DialogDescription';
import DialogFooter from '@/app/_ui/components/Dialog/DialogFooter';
import DialogHeader from '@/app/_ui/components/Dialog/DialogHeader';
import DialogTitle from '@/app/_ui/components/Dialog/DialogTitle';
import useTRPC from '@/lib/trpc/browser';

export interface ShipmentOwnersItem {
  id: string;
  productName: string;
  vintage: number | null;
  cases: number;
  overrideOwnerId: string | null;
  overrideOwnerName: string | null;
  notForSale: boolean | null;
}

export interface ShipmentOwnersProps {
  shipmentId: string;
  /** Who the shipment is for: the owner of every line that names no other */
  shipmentPartner: { id: string; name: string } | null;
  items: ShipmentOwnersItem[];
  partners: { id: string; name: string }[];
  onSaved: () => void;
}

type Availability = 'keep' | 'default' | 'sale' | 'held';

const selectClass =
  'w-full rounded-lg border border-border-primary bg-fill-primary px-3 py-2 text-sm focus:border-text-primary focus:outline-none focus:ring-2 focus:ring-text-primary/20';

/**
 * Who owns which lines of one shipment, and a way to give lines to an owner
 *
 * One supplier invoice can carry several owners' wine, so it stays one
 * shipment and the lines carry their owner (Kevin, 11 Dec 2026: a new
 * shipment per owner split one Cult Wines invoice across jobs). Receiving,
 * the partner portal and the landed emails follow each line's owner.
 */
const ShipmentOwners = ({ shipmentId, shipmentPartner, items, partners, onSaved }: ShipmentOwnersProps) => {
  const api = useTRPC();
  const [open, setOpen] = useState(false);
  const [ownerId, setOwnerId] = useState('');
  const [availability, setAvailability] = useState<Availability>('keep');
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());

  const defaultName = shipmentPartner?.name ?? 'Shipment owner';

  // Each owner once, with its lines and cases, the shipment's own first
  const owners = useMemo(() => {
    const byOwner = new Map<string, { name: string; lines: number; cases: number; held: number }>();
    for (const item of items) {
      const key = item.overrideOwnerId ?? '';
      const entry = byOwner.get(key) ?? {
        name: item.overrideOwnerId ? (item.overrideOwnerName ?? 'Other owner') : defaultName,
        lines: 0,
        cases: 0,
        held: 0,
      };
      entry.lines += 1;
      entry.cases += item.cases;
      if (item.notForSale) entry.held += 1;
      byOwner.set(key, entry);
    }
    return [...byOwner.entries()].sort(([a], [b]) => (a === '' ? -1 : b === '' ? 1 : 0));
  }, [items, defaultName]);

  const ownerLabel = (item: ShipmentOwnersItem) =>
    item.overrideOwnerId ? (item.overrideOwnerName ?? 'Other owner') : defaultName;

  const term = search.trim().toLowerCase();
  const visible = term
    ? items.filter((item) => `${item.productName} ${item.vintage ?? ''} ${ownerLabel(item)}`.toLowerCase().includes(term))
    : items;

  const allVisiblePicked = visible.length > 0 && visible.every((item) => picked.has(item.id));

  const { mutate: assign, isPending } = useMutation(
    api.logistics.admin.assignItemsOwner.mutationOptions({
      onSuccess: (result) => {
        toast.success(
          `${result.updated} line${result.updated === 1 ? '' : 's'} now ${result.ownerName ?? defaultName}'s`,
        );
        setOpen(false);
        setPicked(new Set());
        onSaved();
      },
      onError: (error) => toast.error(error.message),
    }),
  );

  const start = () => {
    setOwnerId('');
    setAvailability('keep');
    setSearch('');
    setPicked(new Set());
    setOpen(true);
  };

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleVisible = () =>
    setPicked((prev) => {
      const next = new Set(prev);
      for (const item of visible) {
        if (allVisiblePicked) next.delete(item.id);
        else next.add(item.id);
      }
      return next;
    });

  if (items.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-primary pt-3">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-muted">
        <span>{owners.length > 1 ? `${owners.length} owners on this invoice:` : 'Owner:'}</span>
        {owners.map(([key, owner]) => (
          <span key={key || 'shipment'} className="inline-flex items-center gap-1.5">
            <span className={`size-1.5 rounded-full ${key ? 'bg-text-primary' : 'bg-text-muted'}`} />
            <span className="font-medium text-text-primary">{owner.name}</span>
            <span className="tabular-nums">
              {owner.lines} line{owner.lines === 1 ? '' : 's'} · {owner.cases} cs
              {owner.held > 0 && ` · ${owner.held} held`}
            </span>
          </span>
        ))}
      </div>
      <button type="button" onClick={start} className="text-xs text-text-primary hover:underline">
        Assign lines to an owner
      </button>

      <Dialog open={open} onOpenChange={(next) => !next && setOpen(false)}>
        <DialogContent className="w-[40rem] max-w-full">
          <DialogHeader>
            <DialogTitle>Assign lines to an owner</DialogTitle>
            <DialogDescription>
              The invoice stays one shipment. Each owner receives their own lines into stock, sees them in their
              portal and is told when they land.
            </DialogDescription>
          </DialogHeader>

          <DialogBody className="space-y-3 px-6 py-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-xs font-medium text-text-muted">Owner</span>
                <select value={ownerId} onChange={(e) => setOwnerId(e.target.value)} className={selectClass}>
                  <option value="">{defaultName} (shipment)</option>
                  {partners
                    .filter((p) => p.id !== shipmentPartner?.id)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-xs font-medium text-text-muted">Availability</span>
                <select
                  value={availability}
                  onChange={(e) => setAvailability(e.target.value as Availability)}
                  className={selectClass}
                >
                  <option value="keep">Leave as it is</option>
                  <option value="held">Held for owner, never listed</option>
                  <option value="sale">For sale</option>
                  <option value="default">Follow the shipment</option>
                </select>
              </label>
            </div>

            <div className="flex items-center gap-2">
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter lines"
                className={`${selectClass} flex-1`}
              />
              <button
                type="button"
                onClick={toggleVisible}
                className="shrink-0 text-xs font-medium text-text-primary hover:underline"
              >
                {allVisiblePicked ? 'Untick shown' : 'Tick shown'}
              </button>
            </div>

            <ul className="max-h-[22rem] divide-y divide-border-muted overflow-y-auto rounded-lg border border-border-muted">
              {visible.map((item) => (
                <li key={item.id}>
                  <label className="flex cursor-pointer items-start gap-3 px-3 py-2 hover:bg-fill-secondary/60">
                    <input
                      type="checkbox"
                      checked={picked.has(item.id)}
                      onChange={() => toggle(item.id)}
                      className="mt-0.5 size-4 shrink-0 accent-current"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm leading-snug text-text-primary">
                        {item.productName}
                        {item.vintage ? ` ${item.vintage}` : ''}
                      </span>
                      <span className="block text-xs text-text-muted">
                        {item.cases} cs · {ownerLabel(item)}
                        {item.notForSale ? ' · held' : ''}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
              {visible.length === 0 && <li className="px-3 py-4 text-sm text-text-muted">No lines match.</li>}
            </ul>
          </DialogBody>

          <DialogFooter className="px-4 py-3">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              colorRole="brand"
              disabled={picked.size === 0 || isPending}
              onClick={() =>
                assign({
                  shipmentId,
                  itemIds: [...picked],
                  ownerId: ownerId || null,
                  ...(availability !== 'keep' && {
                    notForSale: availability === 'default' ? null : availability === 'held',
                  }),
                })
              }
            >
              {isPending
                ? 'Saving…'
                : `Assign ${picked.size || ''} line${picked.size === 1 ? '' : 's'}`.replace('  ', ' ')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ShipmentOwners;
