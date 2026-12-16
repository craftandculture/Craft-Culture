import { and, eq, sql } from 'drizzle-orm';

import lwinPakKey, { lwinPakKeyOf } from '@/app/_wms/utils/lwinPakKey';
import db from '@/database/client';
import { cellarPurchaseItems, cellarPurchases, wmsProductPricing, wmsStock } from '@/database/schema';

/*
  The shipment line a stock row was costed from, as lotShipmentCost chooses it
  (own shipment, then supplier SKU, then exact LWIN18, then latest), but only
  among lines owned by the stock's owner: a parcel moved to a new owner keeps
  the seller's shipment, and the seller's invoice is not what this owner paid.
  Member statements only; the Pricing Manager, catalogue and payouts keep
  lotShipmentCost as it is.
*/
const ownerLineCost = sql`LATERAL (
  SELECT i.product_cost_per_bottle AS product_cost,
         i.landed_cost_per_bottle AS landed_cost,
         (i.shipment_id = ${wmsStock.shipmentId}
           OR NULLIF(i.supplier_sku, '') = NULLIF(${wmsStock.supplierSku}, '')) IS TRUE AS own_line
  FROM logistics_shipment_items i
  JOIN logistics_shipments ls ON ls.id = i.shipment_id
  WHERE i.lwin IS NOT NULL
    AND COALESCE(i.override_owner_id, ls.partner_id) = ${wmsStock.ownerId}
    AND split_part(i.lwin, '-', 1) || '-' || split_part(i.lwin, '-', 2) || '-' || split_part(i.lwin, '-', 4)
      = split_part(${wmsStock.lwin18}, '-', 1) || '-' || split_part(${wmsStock.lwin18}, '-', 2) || '-' || split_part(${wmsStock.lwin18}, '-', 4)
  ORDER BY
    (i.shipment_id = ${wmsStock.shipmentId}) IS TRUE DESC,
    (NULLIF(i.supplier_sku, '') = NULLIF(${wmsStock.supplierSku}, '')) IS TRUE DESC,
    (i.lwin = ${wmsStock.lwin18}) DESC,
    i.created_at DESC
  LIMIT 1
) ship`;

/**
 * What each of an owner's wines cost them, per bottle
 *
 * `importPerBottle` is the paid goods cost: the lot's own invoice line (a line
 * owned by this owner), then the price the owner paid C&C for the wine bought
 * from the pool, then the nearest line for the wine on a shipment line owned
 * by this owner (repacks, and stock with no shipment recorded), then a typed
 * import price. A line owned by anyone else is never used: wine bought from
 * the pool keeps the seller's shipment, so it put C&C's or another member's
 * cost on a member's statement. `landedPerBottle` adds the freight on the
 * owner's line, since the owner paid it: C&C buys sample bottles, and
 * reimburses damage, at this figure.
 * Rows emptied to zero are included, so wine that has already left still has
 * a cost.
 *
 * Keyed by the exact LWIN18, and also by the pack-agnostic wine key where
 * exactly one of the owner's LWIN18s holds that key. Keyed by the wine key
 * alone, two wines differing only in their pack digits (a 6-pack and a
 * repacked single bought at different prices) shared one entry, and whichever
 * row the database happened to return first set the cost for both. Look up
 * the exact code first; the wine key is a fallback for a code the owner does
 * not hold, and answers only when it cannot mean two different wines (the
 * same guard as the statement's own ask lookup).
 *
 * @example
 *   const costs = await getOwnerWineCosts(ownerId);
 *   (costs.get(lwin18) ?? costs.get(lwinPakKeyOf(lwin18)))?.landedPerBottle;
 *
 * @param ownerId - The owner
 * @returns Map of LWIN18, or unambiguous wine key → { importPerBottle, landedPerBottle }
 */
const getOwnerWineCosts = async (ownerId: string) => {
  const [rows, paidRows] = await Promise.all([
    db
    .select({
      lwin18: wmsStock.lwin18,
      productCost: sql<number | null>`ship.product_cost`,
      landedCost: sql<number | null>`ship.landed_cost`,
      ownLine: sql<boolean | null>`ship.own_line`,
      typedImport: wmsProductPricing.importPricePerBottle,
    })
    .from(wmsStock)
    .leftJoin(ownerLineCost, sql`true`)
    .leftJoin(wmsProductPricing, eq(wmsProductPricing.lwin18, wmsStock.lwin18))
    .where(and(eq(wmsStock.ownerId, ownerId))),
    // What the owner paid for wine bought from the pool, highest where bought more than once
    db
      .select({
        key: sql<string>`${lwinPakKey(cellarPurchaseItems.lwin18)}`,
        price: sql<number | null>`NULLIF(MAX(${cellarPurchaseItems.pricePerBottleUsd}), 0)`,
      })
      .from(cellarPurchaseItems)
      .innerJoin(cellarPurchases, eq(cellarPurchases.id, cellarPurchaseItems.purchaseId))
      .where(and(eq(cellarPurchases.buyerPartnerId, ownerId), eq(cellarPurchases.status, 'completed')))
      .groupBy(sql`${lwinPakKey(cellarPurchaseItems.lwin18)}`),
  ]);

  const paidByKey = new Map<string, number>();
  for (const row of paidRows) {
    if (row.price) paidByKey.set(row.key, Number(row.price));
  }

  const costs = new Map<string, { importPerBottle: number | null; landedPerBottle: number | null }>();
  for (const row of rows) {
    const key = row.lwin18;
    // Lines owned by this owner only: another owner's line is their cost, not this owner's
    const line = row.productCost && row.productCost > 0 ? Number(row.productCost) : null;
    const ownLine = row.ownLine ? line : null;
    const nearestLine = row.ownLine ? null : line;
    const paid = paidByKey.get(lwinPakKeyOf(row.lwin18)) ?? null;
    const typed = row.typedImport && row.typedImport > 0 ? row.typedImport : null;
    const importPerBottle = ownLine ?? paid ?? nearestLine ?? typed;
    // Freight rides on the line's cost; a pool purchase price already includes it
    const fromPaid = ownLine == null && paid != null;
    const freight =
      row.landedCost != null && line != null && !fromPaid
        ? Math.max(0, Number(row.landedCost) - line)
        : 0;
    const landedPerBottle = importPerBottle != null ? importPerBottle + freight : null;

    const current = costs.get(key);
    // Prefer a row with a cost over one without
    if (!current || (current.importPerBottle == null && importPerBottle != null)) {
      costs.set(key, {
        importPerBottle: importPerBottle != null ? Math.round(importPerBottle * 100) / 100 : null,
        landedPerBottle: landedPerBottle != null ? Math.round(landedPerBottle * 100) / 100 : null,
      });
    }
  }

  /*
    The wine-key fallback, only where one LWIN18 holds the key. The two kinds
    of key cannot collide: an LWIN18 has four segments, a wine key three.
  */
  const codesPerKey = new Map<string, string[]>();
  for (const lwin18 of costs.keys()) {
    const key = lwinPakKeyOf(lwin18);
    codesPerKey.set(key, [...(codesPerKey.get(key) ?? []), lwin18]);
  }
  for (const [key, codes] of codesPerKey) {
    const only = codes.length === 1 ? costs.get(codes[0] ?? '') : undefined;
    if (only) costs.set(key, only);
  }

  return costs;
};

export default getOwnerWineCosts;
