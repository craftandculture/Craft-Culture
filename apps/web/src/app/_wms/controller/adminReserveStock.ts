import { TRPCError } from '@trpc/server';
import { and, eq, sql } from 'drizzle-orm';

import db from '@/database/client';
import { wmsStock, wmsStockReservations } from '@/database/schema';
import { wmsOperatorProcedure } from '@/lib/trpc/procedures';

import getPickOnlyClaims from '../data/getPickOnlyClaims';
import { reserveStockSchema } from '../schemas/ownershipSchema';

/**
 * Reserve stock for an order line
 *
 * Decreases available cases, increases reserved cases and records the
 * reservation against the order line, in one transaction (audit F8). Before,
 * only the counters moved: nothing said which order held the cases, so
 * cancelling it never gave them back and the counter repair later dropped the
 * reservation silently. Stock reserved for orders (pick_only) that Buying
 * shows was bought for a different order is refused.
 *
 * @example
 *   await trpcClient.wms.admin.ownership.reserve.mutate({
 *     stockId: "uuid",
 *     quantityCases: 5,
 *     orderId: "uuid",
 *     orderNumber: "PCO-0001",
 *     orderType: "pco",
 *     orderItemId: "uuid",
 *   });
 */
const adminReserveStock = wmsOperatorProcedure
  .input(reserveStockSchema)
  .mutation(async ({ input }) => {
    const { stockId, quantityCases, orderId, orderNumber, orderType, orderItemId } = input;

    // Get the stock record
    const [stock] = await db.select().from(wmsStock).where(eq(wmsStock.id, stockId));

    if (!stock) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Stock record not found',
      });
    }

    // Held wine is its owner's, not for an order; reserved-for-orders wine is
    if (stock.notForSale && !stock.pickOnly) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: `${stock.productName} is held for ${stock.ownerName} and not for sale. It cannot be reserved for an order.`,
      });
    }

    if (stock.pickOnly) {
      const claims = await getPickOnlyClaims({ stockIds: [stock.id], orderIds: [orderId] });
      if (claims.claimOf(stock.id) === 'other_order') {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: `${stock.productName} was bought for another order and is reserved for it.`,
        });
      }
    }

    // Check available quantity
    if (stock.availableCases < quantityCases) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: `Insufficient available stock. Available: ${stock.availableCases}, Requested: ${quantityCases}`,
      });
    }

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(wmsStock)
        .set({
          reservedCases: sql`${wmsStock.reservedCases} + ${quantityCases}`,
          availableCases: sql`${wmsStock.availableCases} - ${quantityCases}`,
          updatedAt: new Date(),
        })
        // Only if the cases are still free when written, not just when read
        .where(and(eq(wmsStock.id, stockId), sql`${wmsStock.availableCases} >= ${quantityCases}`))
        .returning();

      if (!row) return null;

      await tx.insert(wmsStockReservations).values({
        stockId: row.id,
        ownerId: row.ownerId,
        orderType,
        orderId,
        orderItemId,
        orderNumber,
        lwin18: row.lwin18,
        productName: row.productName,
        quantityCases,
        status: 'active',
      });

      return row;
    });

    if (!updated) {
      throw new TRPCError({
        code: 'CONFLICT',
        message: 'This stock changed a moment ago. Refresh and try again.',
      });
    }

    return {
      success: true,
      stock: updated,
      message: `Reserved ${quantityCases} cases for order ${orderNumber}`,
      orderId,
    };
  });

export default adminReserveStock;
