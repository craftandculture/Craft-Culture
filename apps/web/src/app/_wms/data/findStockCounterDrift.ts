import { sql } from 'drizzle-orm';

import db from '@/database/client';

interface CounterRow extends Record<string, unknown> {
  id: string;
  lwin18: string;
  product_name: string;
  location_code: string | null;
  owner_name: string | null;
  quantity_cases: number;
  reserved_cases: number;
  available_cases: number;
  held: number;
  updated_at: string | null;
}

/**
 * Stock rows whose reserved or available count disagrees with the holds
 *
 * Available must be the shelf less what active holds promise, and reserved
 * must be those holds. The repair and the ops check both read this, so the
 * check never flags a row the repair would leave alone.
 *
 * @example
 *   const drift = await findStockCounterDrift();
 *
 * @returns Each out-of-line row, with the counts it should have
 */
const findStockCounterDrift = async () => {
  const result = await db.execute<CounterRow>(sql`
    SELECT s.id, s.lwin18, s.product_name, l.location_code, s.owner_name,
           s.quantity_cases, s.reserved_cases, s.available_cases,
           COALESCE(h.held, 0)::int AS held, s.updated_at
      FROM wms_stock s
      LEFT JOIN wms_locations l ON l.id = s.location_id
      LEFT JOIN (
        SELECT stock_id, SUM(quantity_cases)::int AS held
          FROM wms_stock_reservations
         WHERE status = 'active'
         GROUP BY stock_id
      ) h ON h.stock_id = s.id
     WHERE s.reserved_cases IS DISTINCT FROM COALESCE(h.held, 0)
        OR s.available_cases IS DISTINCT FROM GREATEST(s.quantity_cases - COALESCE(h.held, 0), 0)
     ORDER BY s.product_name
  `);

  return result.map((row) => ({
    stockId: row.id,
    lwin18: row.lwin18,
    productName: row.product_name,
    locationCode: row.location_code,
    ownerName: row.owner_name,
    onShelf: Number(row.quantity_cases),
    reservedBefore: Number(row.reserved_cases),
    availableBefore: Number(row.available_cases),
    held: Number(row.held),
    reservedAfter: Number(row.held),
    availableAfter: Math.max(Number(row.quantity_cases) - Number(row.held), 0),
    overHeld: Number(row.held) > Number(row.quantity_cases),
    updatedAt: row.updated_at,
  }));
};

export default findStockCounterDrift;
