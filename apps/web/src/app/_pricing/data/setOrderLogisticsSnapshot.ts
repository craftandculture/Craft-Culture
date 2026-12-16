import { sql } from 'drizzle-orm';

import db from '@/database/client';
import logger from '@/utils/logger';

/**
 * Freeze the distributor's logistics per bottle on an order's pricing snapshot
 *
 * Written with raw SQL so a database the migration has not reached yet only
 * loses the snapshot (logged), never the approval. The order's override row
 * must already exist.
 *
 * @example
 *   await setOrderLogisticsSnapshot(orderId, 1.3615);
 *
 * @param orderId - The private client order
 * @param perBottleUsd - Dollars per bottle to freeze
 * @returns Whether the figure was stored
 */
const setOrderLogisticsSnapshot = async (orderId: string, perBottleUsd: number) => {
  try {
    await db.execute(sql`
      UPDATE order_pricing_overrides
         SET distributor_logistics_per_bottle_usd = ${perBottleUsd}
       WHERE order_id = ${orderId}
    `);
    return true;
  } catch (error) {
    logger.warn('[pricing] could not freeze order logistics; it stays live', {
      orderId,
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
};

export default setOrderLogisticsSnapshot;
