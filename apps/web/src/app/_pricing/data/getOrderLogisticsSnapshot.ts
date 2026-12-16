import { sql } from 'drizzle-orm';
import { cache } from 'react';

import db from '@/database/client';
import logger from '@/utils/logger';

/**
 * The distributor's logistics per bottle frozen on an order at approval
 *
 * Read with raw SQL and never through the Drizzle table, because the column
 * is added by migrate.mjs (16 Dec 2026) and migrations can silently not run:
 * a missing column reads as "no snapshot", so the order falls back to the
 * live rate card exactly as it did before.
 *
 * @example
 *   await getOrderLogisticsSnapshot(orderId); // 1.3615, or null
 *
 * @param orderId - The private client order
 * @returns Dollars per bottle, or null when nothing was frozen
 */
const getOrderLogisticsSnapshot = cache(async (orderId: string) => {
  try {
    const [row] = await db.execute<{ value: number | null }>(sql`
      SELECT distributor_logistics_per_bottle_usd AS value
        FROM order_pricing_overrides
       WHERE order_id = ${orderId}
       LIMIT 1
    `);
    const value = row?.value;
    return value === null || value === undefined ? null : Number(value);
  } catch (error) {
    logger.warn('[pricing] order logistics snapshot unreadable; using live rate', {
      orderId,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
});

export default getOrderLogisticsSnapshot;
