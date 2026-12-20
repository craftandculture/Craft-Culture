import { TRPCError } from '@trpc/server';
import { and, eq, inArray } from 'drizzle-orm';

import db from '@/database/client';
import { partners, privateClientOrders, zohoSalesOrders } from '@/database/schema';

/**
 * Refuse orders that belong to a different distributor from the batch's
 *
 * A batch goes to one distributor, and its "ready" email lists every order on
 * it with the client's name. Nothing checked that the orders were that
 * distributor's, so a City Drinks order put on a TBS batch, or a mis-tap on
 * Quick Dispatch, named a City Drinks client to TBS. A Zoho order's
 * distributor is its customer when that customer is a distributor; a PCO's is
 * the distributor it was assigned.
 * An order whose distributor cannot be told is let through.
 *
 * @example
 *   await refuseOtherDistributorsOrders({ distributorId: batch.distributorId, zohoOrderIds, pcoIds });
 *
 * @param params.distributorId - The batch's distributor; nothing is checked without one
 * @param params.zohoOrderIds - zoho_sales_orders ids going on the batch
 * @param params.pcoIds - private_client_orders ids going on the batch
 */
const refuseOtherDistributorsOrders = async ({
  distributorId,
  zohoOrderIds = [],
  pcoIds = [],
}: {
  distributorId: string | null | undefined;
  zohoOrderIds?: string[];
  pcoIds?: string[];
}) => {
  if (!distributorId) return;
  const wrong: string[] = [];

  if (zohoOrderIds.length > 0) {
    const orders = await db
      .select({ number: zohoSalesOrders.salesOrderNumber, customerId: zohoSalesOrders.zohoCustomerId })
      .from(zohoSalesOrders)
      .where(inArray(zohoSalesOrders.id, zohoOrderIds));
    const customerIds = [...new Set(orders.map((order) => order.customerId).filter((id): id is string => !!id))];
    const customers = customerIds.length
      ? await db
          .select({ id: partners.id, zohoContactId: partners.zohoContactId })
          .from(partners)
          // Only a customer that is itself a distributor says whose batch it is
          .where(and(inArray(partners.zohoContactId, customerIds), eq(partners.type, 'distributor')))
      : [];
    const partnerOf = new Map(customers.map((customer) => [customer.zohoContactId, customer.id]));
    for (const order of orders) {
      const owner = order.customerId ? partnerOf.get(order.customerId) : undefined;
      if (owner && owner !== distributorId) wrong.push(order.number);
    }
  }

  if (pcoIds.length > 0) {
    const orders = await db
      .select({ number: privateClientOrders.orderNumber, distributorId: privateClientOrders.distributorId })
      .from(privateClientOrders)
      .where(inArray(privateClientOrders.id, pcoIds));
    for (const order of orders) {
      if (order.distributorId && order.distributorId !== distributorId) wrong.push(order.number);
    }
  }

  if (wrong.length > 0) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: `These are for another distributor, so they cannot go on this batch: ${wrong.join(', ')}.`,
    });
  }
};

export default refuseOtherDistributorsOrders;
