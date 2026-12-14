import reserveStockForOrderItems from '@/app/_wms/utils/reserveStockForOrderItems';
import db, { client } from '@/database/client';

/**
 * Reserve landed stock for the order a purchase allocation is for
 *
 * Only private-client and pre-order allocations name an order. The stock row
 * is found as received (same wine and vintage, any pack), so a pack changed
 * at goods-in still reserves the right number of cases. Idempotent: an order
 * line already holding a reservation is left alone.
 *
 * @param allocation - The allocation, with its order links
 * @param wine - The line's LWIN18 and bottles to reserve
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
) => {
  const order = allocation.pcoItemId && allocation.pcoId
    ? { type: 'pco' as const, id: allocation.pcoId, itemId: allocation.pcoItemId, number: allocation.pcoNumber ?? 'PCO' }
    : allocation.soItemId && allocation.soId
      ? { type: 'zoho' as const, id: allocation.soId, itemId: allocation.soItemId, number: allocation.soNumber ?? 'SO' }
      : null;

  if (!order) return { reserved: 0, reason: 'No order linked' };
  if (!wine.lwin18) return { reserved: 0, reason: 'The line has no LWIN yet' };

  const prefix = wine.lwin18.slice(0, 12);
  const [stock] = await client<{ lwin18: string; pack: number }[]>`
    SELECT lwin18, GREATEST(COALESCE(case_config, 1), 1) AS pack
    FROM wms_stock
    WHERE lwin18 LIKE ${`${prefix}%`} AND available_cases > 0 AND NOT not_for_sale
    ORDER BY received_at DESC NULLS LAST
    LIMIT 1
  `;

  if (!stock) return { reserved: 0, reason: 'No stock of it available to reserve' };

  const result = await reserveStockForOrderItems({
    orderType: order.type,
    orderId: order.id,
    orderNumber: order.number,
    items: [
      {
        orderItemId: order.itemId,
        lwin18: stock.lwin18,
        productName: wine.productName,
        quantityCases: Math.max(1, Math.ceil(wine.bottles / stock.pack)),
      },
    ],
    db,
  });

  const reserved = result.reserved.reduce((sum, row) => sum + row.quantityReserved, 0);

  return { reserved, reason: reserved ? null : 'Nothing left to reserve' };
};

export default reserveForAllocation;
