import { and, desc, eq, gt, inArray, like, or, sql } from 'drizzle-orm';

import type { wmsStock as wmsStockTable } from '@/database/schema';
import { wmsStock, wmsStockReservations } from '@/database/schema';

import inOurWarehouse from './inOurWarehouse';
import normalizeLwin18 from './normalizeLwin18';

interface ReservationItem {
  orderItemId: string;
  lwin18: string;
  productName: string;
  quantityCases: number;
  /**
   * Reserve on these stock rows only, in this order (goods-in passes the rows
   * just received for the purchase). They may be reserved-for-orders
   * (pick_only) rows; held-for-owner rows are still refused.
   */
  stockIds?: string[];
}

interface ReserveStockParams {
  orderType: 'zoho' | 'pco';
  orderId: string;
  orderNumber: string;
  items: ReservationItem[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any;
}

interface ReservedResult {
  orderItemId: string;
  stockId: string;
  lwin18: string;
  productName: string;
  quantityReserved: number;
}

interface ShortResult {
  orderItemId: string;
  lwin18: string;
  productName: string;
  quantityRequested: number;
  quantityReserved: number;
  shortQuantity: number;
}

/**
 * Reserve WMS stock for a set of order items
 *
 * Matches items to wmsStock by LWIN18 (exact or prefix match),
 * creates reservation records, and decrements availableCases.
 * Handles split allocation across multiple stock records.
 *
 * @example
 *   const result = await reserveStockForOrderItems({
 *     orderType: 'zoho',
 *     orderId: 'uuid',
 *     orderNumber: 'SO-0012',
 *     items: [{ orderItemId: 'uuid', lwin18: '1010279-2015-06-00750', productName: 'Wine', quantityCases: 5 }],
 *     db,
 *   });
 */
const reserveStockForOrderItems = async ({
  orderType,
  orderId,
  orderNumber,
  items,
  db,
}: ReserveStockParams) => {
  const reserved: ReservedResult[] = [];
  const short: ShortResult[] = [];

  for (const item of items) {
    /*
      One transaction per line, under a lock on the line: the "already
      reserved?" check, the stock decrement and the reservation row commit
      together, so a retry or a second goods-in run cannot reserve the line
      twice, and a failure between the two writes cannot leave cases off
      "available" with no reservation to give them back (audit H2/H3).
    */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await db.transaction(async (tx: any) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`hold-line:${item.orderItemId}`}))`);

      // Normalize LWIN18 to dashed format (Zoho imports may lack dashes)
      const normalizedLwin = normalizeLwin18(item.lwin18);

      // Skip if already reserved (idempotent)
      const existingReservations = await tx
        .select({ id: wmsStockReservations.id })
        .from(wmsStockReservations)
        .where(
          and(
            eq(wmsStockReservations.orderItemId, item.orderItemId),
            eq(wmsStockReservations.status, 'active'),
          ),
        );

      if (existingReservations.length > 0) {
        return;
      }

      let remaining = item.quantityCases;
      let totalReserved = 0;

      /*
        Stock held for its owner is never reservable, whatever an order says.

        The catalogue and the quote screens already exclude it, but those are
        lists someone reads; this is the point where wine is actually committed
        to a buyer. A client's cellar being sold out from under them is not a
        mistake worth leaving to the correctness of a filter three screens away.
      */
      /*
        Strategy 0: the rows the caller names (goods-in: the bottles just
        received for this purchase), and nothing else. Reserving "any row of
        the wine" put a PCO's reservation on another owner's shelf row, or a
        magnum, while the purchased cases stayed free (audit F2). These rows
        may be reserved for orders (pick_only), which is what they were bought
        for; a row held for its owner is still refused.
      */
      const named: Array<typeof wmsStockTable.$inferSelect> | null = !item.stockIds
        ? null
        : item.stockIds.length === 0
          ? []
          : await tx
              .select()
              .from(wmsStock)
              .where(
                and(
                  inArray(wmsStock.id, item.stockIds),
                  gt(wmsStock.availableCases, 0),
                  or(eq(wmsStock.notForSale, false), eq(wmsStock.pickOnly, true)),
                  inOurWarehouse(),
                ),
              );
      if (named && item.stockIds) {
        const position = new Map(item.stockIds.map((id, index) => [id, index]));
        named.sort((a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0));
      }

      // Strategy 1: Exact LWIN18 match (using normalized format)
      const stockRecords: Array<typeof wmsStockTable.$inferSelect> = named
        ? named
        : await tx
        .select()
        .from(wmsStock)
        .where(
          and(
            eq(wmsStock.lwin18, normalizedLwin),
            gt(wmsStock.availableCases, 0),
            eq(wmsStock.notForSale, false),
            /*
              Never from a distributor's premises. That wine is out of bond and
              out of the building; a pick list naming it would send somebody to a
              bay that does not hold it.
            */
            inOurWarehouse(),
          ),
        )
        .orderBy(
          // Shelf before pallet, as the pick does — see resolvePickStock
          sql`(SELECT storage_method = 'pallet' FROM wms_locations WHERE wms_locations.id = ${wmsStock.locationId}) NULLS FIRST`,
          desc(wmsStock.availableCases),
        );

      // Strategy 2: Prefix match (for short LWINs like LWIN7/LWIN11)
      if (!named && stockRecords.length === 0 && normalizedLwin.length < 18) {
        const prefixMatches: Array<typeof wmsStockTable.$inferSelect> = await tx
          .select()
          .from(wmsStock)
          .where(
            and(
              like(wmsStock.lwin18, `${normalizedLwin}%`),
              gt(wmsStock.availableCases, 0),
              eq(wmsStock.notForSale, false),
              inOurWarehouse(),
            ),
          )
          .orderBy(
          // Shelf before pallet, as the pick does — see resolvePickStock
          sql`(SELECT storage_method = 'pallet' FROM wms_locations WHERE wms_locations.id = ${wmsStock.locationId}) NULLS FIRST`,
          desc(wmsStock.availableCases),
        );

        stockRecords.push(...prefixMatches);
      }

      /*
        Lock every candidate row in id order before touching any, the order
        holdLines locks in, so a goods-in reservation and the hold sync on the
        same wine cannot each hold a row the other waits for (40P01). The
        counts are read again under the lock, since they may have moved.
      */
      const lockedAvailable = new Map<string, number>();

      if (stockRecords.length > 0) {
        const locked: Array<{ id: string; availableCases: number }> = await tx
          .select({ id: wmsStock.id, availableCases: wmsStock.availableCases })
          .from(wmsStock)
          .where(inArray(wmsStock.id, stockRecords.map((stock) => stock.id)))
          .orderBy(wmsStock.id)
          .for('update');

        for (const row of locked) lockedAvailable.set(row.id, row.availableCases);
      }

      // Reserve across stock records until fulfilled
      for (const stock of stockRecords) {
        if (remaining <= 0) break;

        const available = lockedAvailable.get(stock.id) ?? 0;
        if (available <= 0) continue;

        const toReserve = Math.min(remaining, available);

        // Atomic update with guard
        const [updated] = await tx
          .update(wmsStock)
          .set({
            reservedCases: sql`${wmsStock.reservedCases} + ${toReserve}`,
            availableCases: sql`${wmsStock.availableCases} - ${toReserve}`,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(wmsStock.id, stock.id),
              sql`${wmsStock.availableCases} >= ${toReserve}`,
            ),
          )
          .returning({ id: wmsStock.id });

        if (!updated) continue; // Race condition — another process reserved first

        // Create reservation record
        await tx.insert(wmsStockReservations).values({
          stockId: stock.id,
          /*
            Recorded now, because a stock row can change owner later. Without it,
            an order filled from a shared pool cannot say afterwards whose wine it
            took — and the settlement would be owed to whoever happens to hold the
            row at the time somebody looks.
          */
          ownerId: stock.ownerId,
          orderType,
          orderId,
          orderItemId: item.orderItemId,
          orderNumber,
          lwin18: stock.lwin18,
          productName: item.productName,
          quantityCases: toReserve,
          status: 'active',
        });

        reserved.push({
          orderItemId: item.orderItemId,
          stockId: stock.id,
          lwin18: stock.lwin18,
          productName: item.productName,
          quantityReserved: toReserve,
        });

        remaining -= toReserve;
        totalReserved += toReserve;
      }

      // Track shortages
      if (remaining > 0) {
        short.push({
          orderItemId: item.orderItemId,
          lwin18: item.lwin18,
          productName: item.productName,
          quantityRequested: item.quantityCases,
          quantityReserved: totalReserved,
          shortQuantity: remaining,
        });
      }
    });
  }

  return { reserved, short };
};

export default reserveStockForOrderItems;
