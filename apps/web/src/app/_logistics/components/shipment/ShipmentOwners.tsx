'use client';

import { useMutation } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { buildOwnerTones, cleanOwnerName, isMergedPartnerName, ownerKeyOf } from '@/app/_logistics/utils/ownerTones';
import Button from '@/app/_ui/components/Button/Button';
import Dialog from '@/app/_ui/components/Dialog/Dialog';
import DialogBody from '@/app/_ui/components/Dialog/DialogBody';
import DialogContent from '@/app/_ui/components/Dialog/DialogContent';
import DialogDescription from '@/app/_ui/components/Dialog/DialogDescription';
import DialogFooter from '@/app/_ui/components/Dialog/DialogFooter';
import DialogHeader from '@/app/_ui/components/Dialog/DialogHeader';
import DialogTitle from '@/app/_ui/components/Dialog/DialogTitle';
import useTRPC from '@/lib/trpc/browser';

import HeldChip from './HeldChip';
import OwnerChip from './OwnerChip';

export interface ShipmentOwnersItem {
  id: string;
  productName: string;
  vintage: number | null;
  cases: number;
  overrideOwnerId: string | null;
  overrideOwnerName: string | null;
  notForSale: boolean | null;
  /** Reserved for orders: never listed, but an order may pick it */
  pickOnly?: boolean;
}

export interface ShipmentOwnersProps {
  shipmentId: string;
  /** Who the shipment is for: the owner of every line that names no other */
  shipmentPartner: { id: string; name: string } | null;
  items: ShipmentOwnersItem[];
  partners: { id: string; name: string }[];
  /** The shipment's own for-sale answer, which a line with none follows */
  shipmentHeld: boolean;
  /** The owner the items table is narrowed to ('' = shipment owner), or null for all */
  activeOwnerKey?: string | null;
  onOwnerFilter?: (key: string | null) => void;
  onSaved: () => void;
}

type Availability = 'keep' | 'default' | 'sale' | 'held' | 'reserved';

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
const ShipmentOwners = ({
  shipmentId,
  shipmentPartner,
  items,
  partners,
  shipmentHeld,
  activeOwnerKey = null,
  onOwnerFilter,
  onSaved,
}: ShipmentOwnersProps) => {
  const api = useTRPC();
  const [open, setOpen] = useState(false);
  const [ownerId, setOwnerId] = useState('');
  const [availability, setAvailability] = useState<Availability>('keep');
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  /** Dialog narrowed to one owner's lines ('' = shipment owner), or null for all */
  const [dialogOwner, setDialogOwner] = useState<string | null>(null);

  const partnerId = shipmentPartner?.id ?? null;
  const tones = useMemo(() => buildOwnerTones(items, partnerId), [items, partnerId]);
  const keyOf = (item: ShipmentOwnersItem) => ownerKeyOf(item, partnerId);
  const isHeld = (item: ShipmentOwnersItem) => item.notForSale ?? shipmentHeld;

  const defaultName = shipmentPartner?.name ?? 'Shipment owner';

  // Each owner once, with its lines and cases, the shipment's own first
  const owners = useMemo(() => {
    const byOwner = new Map<string, { name: string; lines: number; cases: number; held: number }>();
    for (const item of items) {
      const key = ownerKeyOf(item, partnerId);
      const entry = byOwner.get(key) ?? {
        name: key ? (item.overrideOwnerName ?? 'Other owner') : defaultName,
        lines: 0,
        cases: 0,
        held: 0,
      };
      entry.lines += 1;
      entry.cases += item.cases;
      if (item.notForSale ?? shipmentHeld) entry.held += 1;
      byOwner.set(key, entry);
    }
    return [...byOwner.entries()].sort(([a], [b]) => (a === '' ? -1 : b === '' ? 1 : 0));
  }, [items, defaultName, partnerId, shipmentHeld]);

  const ownerLabel = (item: ShipmentOwnersItem) =>
    keyOf(item) ? (item.overrideOwnerName ?? 'Other owner') : defaultName;

  const term = search.trim().toLowerCase();
  const visible = items
    .filter((item) => dialogOwner === null || keyOf(item) === dialogOwner)
    .filter(
      (item) =>
        !term || `${item.productName} ${item.vintage ?? ''} ${ownerLabel(item)}`.toLowerCase().includes(term),
    );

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
    setDialogOwner(null);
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
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-primary pt-3">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="text-xs text-text-muted">
          {owners.length > 1 ? `${owners.length} owners on this invoice` : 'Owner'}
        </span>
        {owners.map(([key, owner]) => (
          <span key={key || 'shipment'} className="inline-flex items-center gap-1">
            <OwnerChip
              name={owner.name}
              tone={tones.get(key)}
              detail={`${owner.lines} line${owner.lines === 1 ? '' : 's'} · ${owner.cases} cs`}
              active={activeOwnerKey === key}
              onClick={
                onOwnerFilter && owners.length > 1
                  ? () => onOwnerFilter(activeOwnerKey === key ? null : key)
                  : undefined
              }
              title={owners.length > 1 ? 'Show only this owner\'s lines' : undefined}
            />
            {owner.held > 0 && (
              <HeldChip size="sm" label={owner.held === owner.lines ? 'All held' : `${owner.held} held`} />
            )}
          </span>
        ))}
        {activeOwnerKey !== null && onOwnerFilter && (
          <button
            type="button"
            onClick={() => onOwnerFilter(null)}
            className="text-xs text-text-muted underline hover:text-text-primary"
          >
            Show all lines
          </button>
        )}
      </div>
      <Button size="sm" variant="outline" onClick={start}>
        Assign lines to an owner
      </Button>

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
                  <option value="">{cleanOwnerName(defaultName)} (shipment owner)</option>
                  {partners
                    .filter((p) => p.id !== shipmentPartner?.id && !isMergedPartnerName(p.name))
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
                  <option value="reserved">Reserved for orders, never listed but can be picked</option>
                  <option value="sale">For sale</option>
                  <option value="default">Follow the shipment</option>
                </select>
              </label>
            </div>

            {owners.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-text-muted">Show</span>
                <button
                  type="button"
                  onClick={() => setDialogOwner(null)}
                  className={`rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${
                    dialogOwner === null
                      ? 'bg-text-primary text-fill-primary ring-text-primary'
                      : 'text-text-primary ring-border-primary hover:bg-fill-secondary'
                  }`}
                >
                  All {items.length}
                </button>
                {owners.map(([key, owner]) => (
                  <OwnerChip
                    key={key || 'shipment'}
                    name={owner.name}
                    tone={tones.get(key)}
                    detail={owner.lines}
                    active={dialogOwner === key}
                    onClick={() => setDialogOwner(dialogOwner === key ? null : key)}
                  />
                ))}
              </div>
            )}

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
                      <span className="mt-1 flex flex-wrap items-center gap-1.5">
                        <OwnerChip name={ownerLabel(item)} tone={tones.get(keyOf(item))} size="sm" />
                        {isHeld(item) && (
                          <HeldChip size="sm" {...(item.pickOnly && { label: 'Reserved for orders' })} />
                        )}
                        <span className="text-xs tabular-nums text-text-muted">{item.cases} cs</span>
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
                    notForSale:
                      availability === 'default' ? null : availability === 'held' || availability === 'reserved',
                    pickOnly: availability === 'reserved',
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
