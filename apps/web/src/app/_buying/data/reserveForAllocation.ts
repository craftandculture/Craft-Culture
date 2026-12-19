import getCollectorStockHolds from '@/app/_wms/data/getCollectorStockHolds';
import lwinPackAgnosticPattern from '@/app/_wms/utils/lwinPackAgnosticPattern';
import normalizeLwin18 from '@/app/_wms/utils/normalizeLwin18';
import reserveStockForOrderItems from '@/app/_wms/utils/reserveStockForOrderItems';
import db, { client } from '@/database/client';

/**
 * Reserve landed stock for the order a purchase allocation is for
 *
 * Only private-client and pre-order allocations name an order. The bottles
 * reserved are the ones this purchase landed, and nobody else's (audit F2/H3,
 * 15 Dec 2026). Before, the row was found by `lwin18.slice(0, 12)` across
 * every owner, newest first, skipping held stock: so a PCO's reservation
 * could land on a consignor's shelf row or a magnum, while the purchased
 * cases, marked "Reserved for orders" (pick_only), stayed free for anyone.
 *
 * Rows are matched on the full wine, vintage and bottle size (any pack, so a
 * pack changed at goods-in still matches), for the owner(s) the purchase
 * line's shipments were received for. The shipment just landed comes first,
 * then the line's other shipments; the owner's other rows of the wine only
 * cover cases goods-in merged into an existing row of the same bay.
 * Reserved-for-orders rows are included. Idempotent: an order line already
 * holding a reservation is left alone.
 *
 * @param allocation - The allocation, with its order links
 * @param wine - The line's LWIN18 and bottles to reserve
 * @param received - The purchase line, and the shipment just landed if any
 * @returns Cases reserved, or a reason nothing was
 */
const reserveForAllocation = async (
  allocation: {
    pcoItemId: string | null;
    pcoId: string | null;
    pcoNumber: string | null;
    soItemId: string | null;
    soId: string | null;
    soNumber: string | null;
  },
  wine: { lwin18: string | null; productName: string; bottles: number },
  received: { lineId: string; shipmentId?: string | null },
) => {
  const order = allocation.pcoItemId && allocation.pcoId
    ? { type: 'pco' as const, id: allocation.pcoId, itemId: allocation.pcoItemId, number: allocation.pcoNumber ?? 'PCO' }
    : allocation.soItemId && allocation.soId
      ? { type: 'zoho' as const, id: allocation.soId, itemId: allocation.soItemId, number: allocation.soNumber ?? 'SO' }
      : null;

  if (!order) return { reserved: 0, reason: 'No order linked' };
  if (!wine.lwin18) return { reserved: 0, reason: 'The line has no LWIN yet' };

  // Where the line landed, and whose stock receiving made it (override, else the shipment's partner)
  const landed = await client<{ shipmentId: string; ownerId: string | null }[]>`
    SELECT DISTINCT bls.shipment_id AS "shipmentId",
           COALESCE(lsi.override_owner_id, ls.partner_id) AS "ownerId"
    FROM buy_line_shipments bls
    JOIN logistics_shipments ls ON ls.id = bls.shipment_id
    LEFT JOIN logistics_shipment_items lsi ON lsi.id = bls.shipment_item_id
    WHERE bls.line_id = ${received.lineId} AND bls.received_bottles > 0
  `;
  const ownerIds = [...new Set(landed.map((row) => row.ownerId).filter((id): id is string => !!id))];
  const shipmentIds = [...new Set(landed.map((row) => row.shipmentId))];
  if (ownerIds.length === 0) return { reserved: 0, reason: 'Nothing of this line has been received yet' };

  const lwin18 = normalizeLwin18(wine.lwin18);
  // Same wine, vintage and bottle size, any pack; an odd-shaped code matches exactly
  const pattern = lwinPackAgnosticPattern(lwin18) ?? lwin18;

  const candidates = await client<
    { id: string; pack: number; ownerId: string | null; lwin18: string; notForSale: boolean; pickOnly: boolean }[]
  >`
    SELECT id, GREATEST(COALESCE(case_config, 1), 1) AS pack,
           owner_id AS "ownerId", lwin18, not_for_sale AS "notForSale", pick_only AS "pickOnly"
    FROM wms_stock
    WHERE lwin18 LIKE ${pattern}
      AND owner_id = ANY(${ownerIds}::uuid[])
      AND available_cases > 0
      AND (NOT not_for_sale OR pick_only)
    ORDER BY (shipment_id IS NOT DISTINCT FROM ${received.shipmentId ?? null}::uuid) DESC,
             (shipment_id = ANY(${shipmentIds}::uuid[])) DESC NULLS LAST,
             pick_only DESC,
             received_at DESC NULLS LAST
  `;

  // Rows bought for a different order stay that order's (sweep, 19 Dec 2026)
  const holds = await getCollectorStockHolds(candidates, { orderIds: [order.id] });
  const rows = candidates.filter((row) => !holds.isHeld(row));

  const [first] = rows;
  if (!first) return { reserved: 0, reason: 'None of the landed stock is free to reserve' };

  const result = await reserveStockForOrderItems({
    orderType: order.type,
    orderId: order.id,
    orderNumber: order.number,
    items: [
      {
        orderItemId: order.itemId,
        lwin18,
        productName: wine.productName,
        quantityCases: Math.max(1, Math.ceil(wine.bottles / first.pack)),
        stockIds: rows.map((row) => row.id),
      },
    ],
    db,
  });

  const reserved = result.reserved.reduce((sum, row) => sum + row.quantityReserved, 0);

  return { reserved, reason: reserved ? null : 'Nothing left to reserve' };
};

export default reserveForAllocation;
