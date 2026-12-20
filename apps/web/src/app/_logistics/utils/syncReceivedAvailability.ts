import { and, inArray, sql } from 'drizzle-orm';

import db from '@/database/client';
import { logisticsShipmentItems, logisticsShipments, partners, wmsStock } from '@/database/schema';

/**
 * Make received stock say what its shipment and lines now say about sale.
 *
 * Receiving copies the answer onto the stock once — the line's own setting,
 * else the shipment's — and nothing carried a later change across. A line
 * held for its owner before landing stayed held on the shelf however the line
 * or the shipment was changed afterwards: SHP-2026-0018 was marked for sale,
 * released and priced, and none of its 68 wines reached a price list.
 *
 * Same rule as receiving, recomputed for every stock row the shipments hold,
 * so it is the one definition whichever control moved.
 *
 * @param shipmentIds - Shipments whose received stock should be brought in line
 */
const syncReceivedAvailability = async (shipmentIds: string[]) => {
  if (shipmentIds.length === 0) return 0;

  const rows = await db
    .update(wmsStock)
    .set({
      /*
        A member's held wine is never put on sale from here: it goes on sale
        only through their own offer. Held from Stock Explorer, or back from a
        withdrawn offer, it stayed held only until someone edited any line of
        its shipment, then reappeared on the lists (sweep, 19 Dec 2026).
      */
      notForSale: sql`CASE WHEN ${wmsStock.notForSale} AND ${wmsStock.ownerId} IN (
          SELECT ${partners.id} FROM ${partners} WHERE ${partners.type} = 'private_collector'
        ) THEN true ELSE COALESCE(
        (
          SELECT BOOL_OR(${logisticsShipmentItems.notForSale})
          FROM ${logisticsShipmentItems}
          WHERE ${logisticsShipmentItems.shipmentId} = ${wmsStock.shipmentId}
            AND ${logisticsShipmentItems.lwin} = ${wmsStock.lwin18}
            AND ${logisticsShipmentItems.notForSale} IS NOT NULL
        ),
        (
          SELECT ${logisticsShipments.notForSale}
          FROM ${logisticsShipments}
          WHERE ${logisticsShipments.id} = ${wmsStock.shipmentId}
        ),
        ${wmsStock.notForSale}
      ) END`,
      /*
        Reserved for orders: a line marked pick-only whose own answer, or its
        shipment's, is held. Anything else is plainly held or for sale.
      */
      pickOnly: sql`COALESCE(
        (
          SELECT BOOL_OR(
            ${logisticsShipmentItems.pickOnly}
            AND COALESCE(${logisticsShipmentItems.notForSale}, ${logisticsShipments.notForSale})
          )
          FROM ${logisticsShipmentItems}
          JOIN ${logisticsShipments} ON ${logisticsShipments.id} = ${logisticsShipmentItems.shipmentId}
          WHERE ${logisticsShipmentItems.shipmentId} = ${wmsStock.shipmentId}
            AND ${logisticsShipmentItems.lwin} = ${wmsStock.lwin18}
        ),
        false
      )`,
      updatedAt: new Date(),
    })
    /*
      Only rows still owned by whoever the shipment delivered to — the
      shipment's partner, or a line's own owner where receiving overrode it.
      Wine that has since changed hands is not the shipment's to decide: a
      cellar member who bought a case from us holds it not-for-sale, and
      recomputing every row of the shipment put that case back on our lists
      the next time anyone touched the shipment's availability.
    */
    .where(
      and(
        inArray(wmsStock.shipmentId, shipmentIds),
        sql`${wmsStock.ownerId} IN (
          SELECT ${logisticsShipments.partnerId}
          FROM ${logisticsShipments}
          WHERE ${logisticsShipments.id} = ${wmsStock.shipmentId}
            AND ${logisticsShipments.partnerId} IS NOT NULL
          UNION
          SELECT ${logisticsShipmentItems.overrideOwnerId}
          FROM ${logisticsShipmentItems}
          WHERE ${logisticsShipmentItems.shipmentId} = ${wmsStock.shipmentId}
            AND ${logisticsShipmentItems.lwin} = ${wmsStock.lwin18}
            AND ${logisticsShipmentItems.overrideOwnerId} IS NOT NULL
        )`,
      ),
    )
    .returning({ id: wmsStock.id });

  return rows.length;
};

export default syncReceivedAvailability;
