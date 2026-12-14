'use client';

import { useQuery } from '@tanstack/react-query';

import useTRPC from '@/lib/trpc/browser';

import purposeTone from './purposeTone';

/**
 * "What to do" for each line of a shipment, from the purchase it was bought
 * on. One plain instruction per line; receiving itself is unchanged.
 *
 * @param shipmentItemId - Show just this line's instruction (Receiving)
 */
const ShipmentInstructions = ({ shipmentId, shipmentItemId }: { shipmentId: string; shipmentItemId?: string }) => {
  const api = useTRPC();
  const query = useQuery({ ...api.buying.getShipmentInstructions.queryOptions({ shipmentId }), retry: false, staleTime: 60_000 });
  const rows = (query.data ?? []).filter((row) => !shipmentItemId || row.shipmentItemId === shipmentItemId);

  if (rows.length === 0) return null;

  return (
    <div className="space-y-1">
      {rows.map((row) => (
        <div
          key={row.shipmentItemId}
          className={`flex items-start gap-2 rounded-lg px-3 py-2 text-sm font-medium ring-1 ring-inset ${purposeTone[row.purpose] ?? purposeTone.stock}`}
        >
          <span className="shrink-0">{row.done ? '✓' : 'What to do:'}</span>
          <span>
            {row.instruction}
            <span className="block text-xs font-normal opacity-75">
              {row.purchaseNumber}
              {row.done && row.doneNote ? ` · ${row.doneNote}` : ''}
            </span>
          </span>
        </div>
      ))}
    </div>
  );
};

export default ShipmentInstructions;
