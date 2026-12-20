import { TRPCError } from '@trpc/server';
import { and, eq, isNull } from 'drizzle-orm';

import type db from '@/database/client';
import { wmsStock } from '@/database/schema';

type Tx = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * The stock row that cases arriving at a bay may join, or null to start a new one
 *
 * One rule for every writer (transfer, repack, add to stock, ownership
 * transfer). Cases join a row only of the same wine, bay, owner AND shipment,
 * held the same way:
 * - Joining another shipment's row gave the cases that shipment's BOE, lot,
 *   arrangement and commission, so re-exports and payouts used the wrong ones.
 * - The table allows one row per wine, bay, shipment and owner
 *   (wms_stock_lwin18_location_shipment_unique). A row on that key but held
 *   differently was missed by the old lookups, and the insert that followed
 *   failed with a raw 500. It is now a clear refusal: held and for-sale wine
 *   are never merged, so the operator puts the cases in another bay.
 *
 * Locks the row it returns.
 *
 * @example
 *   const target = await findStockMergeRow(tx, { lwin18, locationId, ownerId, shipmentId, notForSale, pickOnly });
 *
 * @returns The row to add to, or null when a new row is needed
 */
const findStockMergeRow = async (
  tx: Tx,
  source: {
    lwin18: string;
    locationId: string;
    ownerId: string;
    shipmentId: string | null;
    notForSale: boolean;
    pickOnly: boolean;
  },
) => {
  const rows = await tx
    .select()
    .from(wmsStock)
    .where(
      and(
        eq(wmsStock.lwin18, source.lwin18),
        eq(wmsStock.locationId, source.locationId),
        eq(wmsStock.ownerId, source.ownerId),
        source.shipmentId === null ? isNull(wmsStock.shipmentId) : eq(wmsStock.shipmentId, source.shipmentId),
      ),
    )
    .for('update');

  const same = rows.find((row) => row.notForSale === source.notForSale && row.pickOnly === source.pickOnly);
  if (same) return same;

  // Null shipments are not covered by the unique index, so a new row is fine
  if (rows.length > 0 && source.shipmentId !== null) {
    const held = rows[0]!.notForSale ? 'held for its owner' : 'on sale';
    throw new TRPCError({
      code: 'CONFLICT',
      message: `That bay already holds this wine from the same shipment and owner, ${held}. Held and for-sale wine are never mixed: use a different bay.`,
    });
  }

  return null;
};

export default findStockMergeRow;
