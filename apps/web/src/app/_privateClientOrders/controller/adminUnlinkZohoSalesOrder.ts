import { TRPCError } from '@trpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';

import db from '@/database/client';
import {
  privateClientOrderActivityLogs,
  privateClientOrders,
} from '@/database/schema';
import { adminProcedure } from '@/lib/trpc/procedures';
import logger from '@/utils/logger';

import { CLAIM } from '../utils/planZohoSalesOrder';
import {
  UNLINKED_ACTION,
  type UnlinkedSalesOrderMetadata,
} from '../utils/unlinkedSalesOrders';

/**
 * Forget the Zoho sales order this private client order raised
 *
 * Raising one writes its id here so a second press cannot raise a duplicate.
 * That guard has no counterpart: a sales order deleted or voided in Zoho left
 * the PCO permanently pointing at a document that no longer exists, refusing to
 * raise another, and only reachable with a hand on the database.
 *
 * It clears our record and touches nothing in Zoho. Deleting the sales order
 * there is a separate, deliberate act — doing it from here would turn an
 * "actually, raise that again" into the silent destruction of a document the
 * accounts may already have acted on.
 *
 * The sales order is written to the order's timeline. Raising again never
 * links it back (it carries the old prices): while it is still live in Zoho
 * the raise refuses and asks for it to be voided there first.
 *
 * @example
 *   await trpcClient.privateClientOrders.adminUnlinkZohoSalesOrder.mutate({
 *     orderId,
 *   });
 */
const adminUnlinkZohoSalesOrder = adminProcedure
  .input(z.object({ orderId: z.string().uuid() }))
  .mutation(async ({ ctx, input }) => {
    const [order] = await db
      .select({
        id: privateClientOrders.id,
        orderNumber: privateClientOrders.orderNumber,
        salesOrderId: privateClientOrders.zohoSalesOrderId,
        salesOrderNumber: privateClientOrders.zohoSalesOrderNumber,
      })
      .from(privateClientOrders)
      .where(eq(privateClientOrders.id, input.orderId));

    if (!order) {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'Order not found' });
    }

    if (!order.salesOrderId) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'This order has no sales order linked.',
      });
    }

    // A raise in progress is not a sales order; it hands its claim back itself
    if (order.salesOrderId === CLAIM) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'A sales order is being raised from this order right now. Try again in a moment.',
      });
    }

    await db
      .update(privateClientOrders)
      .set({
        zohoSalesOrderId: null,
        zohoSalesOrderNumber: null,
        zohoSalesOrderCreatedAt: null,
        updatedAt: new Date(),
      })
      .where(eq(privateClientOrders.id, input.orderId));

    /*
      Recorded so the next raise knows this sales order was dropped on
      purpose: it must not be linked back, and must be voided in Zoho before
      a new one is raised.
    */
    const metadata: UnlinkedSalesOrderMetadata = {
      salesOrderId: order.salesOrderId,
      salesOrderNumber: order.salesOrderNumber,
    };

    await db.insert(privateClientOrderActivityLogs).values({
      orderId: order.id,
      userId: ctx.user.id,
      action: UNLINKED_ACTION,
      notes: `Zoho sales order ${order.salesOrderNumber ?? order.salesOrderId} unlinked. Void it in Zoho before raising a new one.`,
      metadata,
    });

    logger.info('[PCO] Zoho sales order unlinked', {
      orderNumber: order.orderNumber,
      salesOrderId: order.salesOrderId,
      salesOrderNumber: order.salesOrderNumber,
    });

    return {
      unlinked: order.salesOrderNumber ?? order.salesOrderId,
      /*
        Said plainly, because the number is still live in Zoho: the next raise
        refuses until it is voided there.
      */
      stillInZoho: true,
    };
  });

export default adminUnlinkZohoSalesOrder;
