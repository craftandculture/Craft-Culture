import { sql } from 'drizzle-orm';

import db from '@/database/client';

/**
 * Put stock rows' reserved and available counts back in line with the holds
 * that actually exist
 *
 * Available is what the price lists and order desk offer, so it must never
 * exceed what is on the shelf less what active holds promise. Counts only: the
 * shelf quantity is the truth and is not touched, and no hold is created or
 * released. The rule is the one `findStockCounterDrift` reports by, so a row
 * it flags is a row this changes, and the reverse.
 *
 * @example
 *   await repairStockCounters(); // every drifted row
 *   await repairStockCounters(['uuid']); // one row, for the stock checker
 *
 * @param stockIds - Limit the repair to these rows; every row when omitted
 * @returns The ids of the rows changed
 */
const repairStockCounters = async (stockIds?: string[]) => {
  if (stockIds && stockIds.length === 0) return [];

  const only = stockIds
    ? sql`AND s.id IN (${sql.join(
        stockIds.map((id) => sql`${id}::uuid`),
        sql`, `,
      )})`
    : sql``;

  const changed = await db.execute<{ id: string }>(sql`
    UPDATE wms_stock s
       SET reserved_cases = COALESCE(h.held, 0),
           available_cases = GREATEST(s.quantity_cases - COALESCE(h.held, 0), 0),
           updated_at = NOW()
      FROM wms_stock s2
      LEFT JOIN (
        SELECT stock_id, SUM(quantity_cases)::int AS held
          FROM wms_stock_reservations
         WHERE status = 'active'
         GROUP BY stock_id
      ) h ON h.stock_id = s2.id
     WHERE s.id = s2.id
       AND (s.reserved_cases IS DISTINCT FROM COALESCE(h.held, 0)
         OR s.available_cases IS DISTINCT FROM GREATEST(s.quantity_cases - COALESCE(h.held, 0), 0))
       ${only}
     RETURNING s.id
  `);

  return changed.map((row) => row.id);
};

export default repairStockCounters;
