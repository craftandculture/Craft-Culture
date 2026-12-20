import { and, eq, ilike, inArray, notInArray, or, sql } from 'drizzle-orm';

import notePickListUpdate from '@/app/_warehouseUpdates/data/notePickListUpdate';
import announcePickList from '@/app/_wms/data/announcePickList';
import releaseStockReservations from '@/app/_wms/utils/releaseStockReservations';
import db from '@/database/client';
import { wmsPickListItems, wmsPickLists, zohoSalesOrders } from '@/database/schema';
import logger from '@/utils/logger';

/**
 * Stop the warehouse working on a PCO that has just been cancelled
 *
 * Cancelling from the order page changed only the PCO: its holds stayed
 * active, the pick list for its Zoho order stayed live on the floor, and the
 * order kept its stock (review, 20 Dec 2026). For the PCO and every Zoho order
 * raised for it that has not left the warehouse:
 * - the PCO's own holds are released;
 * - an open pick list with nothing picked is cancelled;
 * - the order's holds are released and it is marked cancelled here, so the
 *   Zoho sync stops holding stock for it.
 * Anything already picked is left exactly as it is and reported, so someone
 * returns it to stock (allowed while it is still in the warehouse) and voids
 * the Zoho order.
 *
 * Never throws: the cancellation stands either way.
 *
 * @example
 *   const notes = await stopWarehouseWorkForCancelledPco({ id, orderNumber, zohoSalesOrderId });
 *
 * @returns Lines for the activity log: what was stopped, what needs a person
 */
const stopWarehouseWorkForCancelledPco = async (pco: {
  id: string;
  orderNumber: string;
  zohoSalesOrderId: string | null;
}) => {
  const notes: string[] = [];
  try {
    await releaseStockReservations({ orderId: pco.id, orderType: 'pco', reason: 'Order cancelled', db });

    const orders = await db
      .select({
        id: zohoSalesOrders.id,
        salesOrderNumber: zohoSalesOrders.salesOrderNumber,
        status: zohoSalesOrders.status,
      })
      .from(zohoSalesOrders)
      .where(
        and(
          notInArray(zohoSalesOrders.status, ['dispatched', 'delivered', 'cancelled']),
          or(
            eq(zohoSalesOrders.privateClientOrderId, pco.id),
            pco.zohoSalesOrderId ? eq(zohoSalesOrders.zohoSalesOrderId, pco.zohoSalesOrderId) : sql`false`,
            ilike(zohoSalesOrders.referenceNumber, `%${pco.orderNumber}%`),
          ),
        ),
      );

    for (const order of orders) {
      const lists = await db
        .select({ id: wmsPickLists.id, pickListNumber: wmsPickLists.pickListNumber })
        .from(wmsPickLists)
        .where(and(eq(wmsPickLists.orderId, order.id), inArray(wmsPickLists.status, ['pending', 'in_progress'])));

      const picked = lists.length
        ? await db
            .select({ id: wmsPickListItems.id })
            .from(wmsPickListItems)
            .where(
              and(
                inArray(
                  wmsPickListItems.pickListId,
                  lists.map((list) => list.id),
                ),
                or(sql`${wmsPickListItems.isPicked} IS TRUE`, sql`COALESCE(${wmsPickListItems.pickedQuantity}, 0) > 0`),
              ),
            )
            .limit(1)
        : [];

      if (picked.length > 0 || order.status === 'picked') {
        notes.push(
          `${order.salesOrderNumber} has wine already picked: return it to stock and void the order in Zoho. Its pick list was left as it is.`,
        );
        continue;
      }

      for (const list of lists) {
        await db
          .update(wmsPickLists)
          .set({ status: 'cancelled', updatedAt: new Date() })
          .where(eq(wmsPickLists.id, list.id));
        await announcePickList(list.id, 'cancelled');
        await notePickListUpdate(list.id, 'cancelled');
      }

      await releaseStockReservations({ orderId: order.id, orderType: 'zoho', reason: `${pco.orderNumber} cancelled`, db });
      await db
        .update(zohoSalesOrders)
        .set({ status: 'cancelled', updatedAt: new Date() })
        .where(eq(zohoSalesOrders.id, order.id));

      notes.push(
        `${order.salesOrderNumber}: stock released${lists.length ? `, ${lists.map((list) => list.pickListNumber).join(', ')} cancelled` : ''}. Void it in Zoho.`,
      );
    }
  } catch (error) {
    logger.error('Could not stop warehouse work for a cancelled PCO', { pcoId: pco.id, error });
    notes.push('The warehouse could not be updated automatically: check its pick list and holds.');
  }
  return notes;
};

export default stopWarehouseWorkForCancelledPco;
