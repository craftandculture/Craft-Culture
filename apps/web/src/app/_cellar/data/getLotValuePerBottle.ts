import { and, eq, inArray, sql } from 'drizzle-orm';

import lwinPakKey from '@/app/_wms/utils/lwinPakKey';
import db from '@/database/client';
import {
  logisticsShipmentItems,
  logisticsShipments,
  wmsStock,
} from '@/database/schema';

/**
 * What the bottles in a given stock row cost on the shipment they came in on
 *
 * A release takes bottles from particular stock rows, and each row came in on
 * one shipment. The value of a released bottle is that shipment line's cost:
 * the supplier invoice at the shipment's FX, the same figure the lot cost and
 * the statement show.
 *
 * Valuing by wine instead (the member's highest cost for that wine across all
 * their shipments) overcharged: REL-2026-0015 came out $8.17 above its
 * commercial invoice because one of its wines had also arrived at a higher
 * price in another lot (Sophie, 10 December 2026). Two members holding the
 * same wine from different lots each keep their own price too.
 *
 * Only a line owned by the stock's holder counts, so wine a member bought from
 * the pool, which arrived on someone else's line, falls through to the price
 * they paid in `getMemberValuePerBottle`.
 *
 * @example
 *   const lotValues = await getLotValuePerBottle(stockIds);
 *   const value = lotValues.get(stockId) ?? memberValue;
 *
 * @param stockIds - The stock rows being released
 * @returns Cost per bottle, keyed by stock id; rows with no matching line are absent
 */
const getLotValuePerBottle = async (stockIds: (string | null | undefined)[]) => {
  const ids = [...new Set(stockIds.filter((id): id is string => !!id))];

  const values = new Map<string, number>();

  if (ids.length === 0) return values;

  const rows = await db
    .select({
      stockId: wmsStock.id,
      cost: sql<number | null>`NULLIF(MAX(${logisticsShipmentItems.productCostPerBottle}), 0)`,
    })
    .from(wmsStock)
    .innerJoin(
      logisticsShipmentItems,
      and(
        eq(logisticsShipmentItems.shipmentId, wmsStock.shipmentId),
        sql`${lwinPakKey(logisticsShipmentItems.lwin)} = ${lwinPakKey(wmsStock.lwin18)}`,
      ),
    )
    .innerJoin(
      logisticsShipments,
      eq(logisticsShipments.id, logisticsShipmentItems.shipmentId),
    )
    .where(
      and(
        inArray(wmsStock.id, ids),
        sql`COALESCE(${logisticsShipmentItems.overrideOwnerId}, ${logisticsShipments.partnerId}) = ${wmsStock.ownerId}`,
      ),
    )
    .groupBy(wmsStock.id);

  for (const row of rows) {
    if (row.cost) values.set(row.stockId, Number(row.cost));
  }

  return values;
};

export default getLotValuePerBottle;
