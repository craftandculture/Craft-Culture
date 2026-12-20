import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';

import { wmsStock } from '@/database/schema';

/**
 * The shipment line a stock row was costed from, as a LATERAL join named `ship`
 *
 * Exposes `ship.product_cost` (paid goods per bottle, ex-freight),
 * `ship.landed_cost`, `ship.shipment_id` and `ship.own_line` for each `wms_stock` row in the query.
 *
 * A price used to be "the latest shipment line for this wine", matched on LWIN7,
 * vintage and size and nothing else. Two lots of one wine therefore shared one
 * cost, whichever arrived last:
 * - Arnoux-Lachaux village Chambolle 2021 (€234) took the Clos des Danguerins
 *   price (€481), because the two arrived on one invoice under one LWIN7 and
 *   differed only in the pack digits;
 * - Ihab's 2 cases of Montille Bourgogne Chardonnay took Crurated's cost for
 *   their 30, one product row with one price for two owners' stock.
 *
 * So the line is chosen for THIS stock row, most specific first:
 * 1. on the shipment the stock arrived on (which also fixes the owner),
 * 2. the same supplier SKU (Crurated W-codes tell two wines apart even when
 *    they were filed under one LWIN),
 * 3. the exact LWIN18, pack included,
 * 4. then the latest line for the wine anywhere — the old rule, kept only for
 *    stock with no shipment recorded, and for repacks, which have no line of
 *    their own and inherit the base wine's per-bottle cost. Among those, a
 *    line with a cost and one on an inbound shipment that has reached us come
 *    first: the newest line alone could be an uncosted draft, or an outbound
 *    line, and price the wine at nothing.
 *
 * `ship.own_line` says the line is the stock's own (its shipment or its supplier
 * SKU) rather than a stand-in. An own line's invoice cost beats a typed import
 * price: Sophie's check of 15 Oct 2026 found 32 of 40 private-client lines
 * showing whole-dollar figures typed onto the shared per-wine row (Groffier
 * Bonnes Mares $700 against an invoice of $1,213), hiding the invoice entirely.
 *
 * The consignment payout needs the same answer — what this lot cost its owner —
 * so this is the one place it is decided.
 *
 * @example
 *   db.select({ cost: sql`ship.product_cost` })
 *     .from(wmsStock)
 *     .leftJoin(lotShipmentCost, sql`true`);
 */
/** The stock row a lot is chosen for: column references, or an alias's */
interface LotStockRef {
  shipmentId: SQL;
  supplierSku: SQL;
  lwin18: SQL;
}

/** The chosen line for one stock row, as a SELECT (see above) */
const lotLineFor = (stock: LotStockRef) => sql`
  SELECT i.product_cost_per_bottle AS product_cost,
         i.landed_cost_per_bottle AS landed_cost,
         i.shipment_id AS shipment_id,
         -- true when this is the stock's own invoice line, not a stand-in
         (i.shipment_id = ${stock.shipmentId}
           OR NULLIF(i.supplier_sku, '') = NULLIF(${stock.supplierSku}, '')) IS TRUE AS own_line
  FROM logistics_shipment_items i
  LEFT JOIN logistics_shipments lsc ON lsc.id = i.shipment_id
  WHERE i.lwin IS NOT NULL
    AND split_part(i.lwin, '-', 1) || '-' || split_part(i.lwin, '-', 2) || '-' || split_part(i.lwin, '-', 4)
      = split_part(${stock.lwin18}, '-', 1) || '-' || split_part(${stock.lwin18}, '-', 2) || '-' || split_part(${stock.lwin18}, '-', 4)
  ORDER BY
    (i.shipment_id = ${stock.shipmentId}) IS TRUE DESC,
    (NULLIF(i.supplier_sku, '') = NULLIF(${stock.supplierSku}, '')) IS TRUE DESC,
    (i.lwin = ${stock.lwin18}) DESC,
    (i.product_cost_per_bottle > 0) IS TRUE DESC,
    (lsc.type = 'inbound' AND lsc.status::text IN ('at_warehouse', 'partially_received', 'delivered')) IS TRUE DESC,
    i.created_at DESC
  LIMIT 1`;

/**
 * The same per-row join under another name, for a query that also joins the
 * pricing lot as `ship` (a valuation beside a price)
 *
 * @param alias - The join's name
 */
export const lotShipmentCostAs = (alias: string) => sql`LATERAL (${lotLineFor({
  shipmentId: sql`${wmsStock.shipmentId}`,
  supplierSku: sql`${wmsStock.supplierSku}`,
  lwin18: sql`${wmsStock.lwin18}`,
})}) ${sql.raw(alias)}`;

const lotShipmentCost = lotShipmentCostAs('ship');

/**
 * The cost lot a wine is PRICED from, for each stock row, as a LATERAL join
 * named `ship` with the same columns as `lotShipmentCost`
 *
 * A wine one owner holds has one price, so it is priced from one lot: the
 * newest on-hand row of that wine and owner (the newest of any row when none
 * is on hand), costed by `lotShipmentCost`'s rules. Every stock row of the
 * wine and owner resolves to that same lot.
 *
 * Chosen from ALL the owner's rows of the wine, not just the rows a query
 * happens to keep. The Pricing Manager kept every on-hand row and the price
 * list kept only those available to sell, so when the newest case was
 * reserved or held the two priced one wine from different invoices.
 *
 * Valuations (stock at cost) want each row's own lot instead: use
 * `lotShipmentCost` for those.
 *
 * @example
 *   db.select({ ...stockPricingSelect })
 *     .from(wmsStock)
 *     .leftJoin(pricingLotShipmentCost, sql`true`);
 */
export const pricingLotShipmentCost = sql`LATERAL (
  SELECT lot.* FROM (
    SELECT pl.shipment_id, pl.supplier_sku, pl.lwin18 FROM wms_stock pl
     WHERE pl.lwin18 = ${wmsStock.lwin18}
       AND pl.owner_id IS NOT DISTINCT FROM ${wmsStock.ownerId}
     ORDER BY (pl.quantity_cases > 0) DESC, pl.received_at DESC NULLS LAST, pl.id
     LIMIT 1
  ) pick
  CROSS JOIN LATERAL (${lotLineFor({
    shipmentId: sql`pick.shipment_id`,
    supplierSku: sql`pick.supplier_sku`,
    lwin18: sql`pick.lwin18`,
  })}) lot
) ship`;

export default lotShipmentCost;
