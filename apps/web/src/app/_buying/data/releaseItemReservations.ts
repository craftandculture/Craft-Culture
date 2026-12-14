import { client } from '@/database/client';

/**
 * Release the active reservations one order line holds, putting the cases
 * back to available
 *
 * Used when a purchase line stops being for that order. Picked reservations
 * are never touched: those bottles have physically gone to the order.
 *
 * @param orderItemId - The PCO item or Zoho sales order item
 * @returns Cases released
 */
const releaseItemReservations = async (orderItemId: string) =>
  client.begin(async (tx) => {
    const rows = await tx<{ id: string; stockId: string; cases: number }[]>`
      UPDATE wms_stock_reservations
      SET status = 'released', released_at = now(), release_reason = 'Purchase line changed purpose (Buying)'
      WHERE order_item_id = ${orderItemId} AND status = 'active'
      RETURNING id, stock_id AS "stockId", quantity_cases AS cases
    `;

    for (const row of rows) {
      await tx`
        UPDATE wms_stock
        SET reserved_cases = GREATEST(reserved_cases - ${row.cases}, 0),
            available_cases = available_cases + ${row.cases},
            updated_at = now()
        WHERE id = ${row.stockId}
      `;
    }

    return rows.reduce((sum, row) => sum + row.cases, 0);
  });

export default releaseItemReservations;
