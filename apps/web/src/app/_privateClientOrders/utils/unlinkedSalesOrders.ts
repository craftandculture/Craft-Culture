import { and, eq } from 'drizzle-orm';

import db from '@/database/client';
import { privateClientOrderActivityLogs } from '@/database/schema';

/** The timeline action an unlink is logged under, read back by the raise */
export const UNLINKED_ACTION = 'zoho_sales_order_unlinked';

/** What an unlink writes into the log's metadata */
export interface UnlinkedSalesOrderMetadata {
  salesOrderId: string;
  salesOrderNumber: string | null;
}

/**
 * The Zoho sales orders deliberately unlinked from a PCO
 *
 * Read from the order's timeline, where the unlink writes each one. The raise
 * looks for a sales order already carrying the PCO number and links it rather
 * than raising a duplicate; without this it found the very order someone had
 * just unlinked to change the prices, and linked it straight back, old prices
 * and all.
 *
 * @example
 *   const unlinked = await getUnlinkedSalesOrders(orderId);
 *   unlinked.has('4639000000123456');
 *
 * @param orderId - The private client order
 * @returns Zoho sales order id → its number, as recorded at unlink
 */
const getUnlinkedSalesOrders = async (orderId: string) => {
  const rows = await db
    .select({ metadata: privateClientOrderActivityLogs.metadata })
    .from(privateClientOrderActivityLogs)
    .where(
      and(
        eq(privateClientOrderActivityLogs.orderId, orderId),
        eq(privateClientOrderActivityLogs.action, UNLINKED_ACTION),
      ),
    );

  const unlinked = new Map<string, string | null>();
  for (const row of rows) {
    const meta = row.metadata as Partial<UnlinkedSalesOrderMetadata> | null;
    if (meta?.salesOrderId) {
      unlinked.set(meta.salesOrderId, meta.salesOrderNumber ?? null);
    }
  }

  return unlinked;
};

export default getUnlinkedSalesOrders;
