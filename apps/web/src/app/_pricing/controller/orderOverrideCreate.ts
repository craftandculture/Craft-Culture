import { TRPCError } from '@trpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';

import assertOrderPricingEditable from '@/app/_privateClientOrders/utils/assertOrderPricingEditable';
import db from '@/database/client';
import { orderPricingOverrides, privateClientOrders } from '@/database/schema';
import { adminProcedure } from '@/lib/trpc/procedures';

const inputSchema = z.object({
  orderId: z.string().uuid(),
  // Margins divide by (1 - margin/100), so they must stay below 100
  ccMarginPercent: z.number().min(0).lt(100).optional(),
  importDutyPercent: z.number().min(0).max(100).optional(),
  transferCostPercent: z.number().min(0).max(100).optional(),
  distributorMarginPercent: z.number().min(0).lt(100).optional(),
  vatPercent: z.number().min(0).max(100).optional(),
  notes: z.string().optional(),
});

/**
 * Create or update order-level bespoke pricing overrides
 *
 * Used when admin approves an order with "Bespoke" pricing selected.
 */
const orderOverrideCreate = adminProcedure.input(inputSchema).mutation(async ({ input, ctx }) => {
  const { orderId, notes, ...variables } = input;
  const { user } = ctx;

  const [order] = await db
    .select({
      status: privateClientOrders.status,
      zohoSalesOrderId: privateClientOrders.zohoSalesOrderId,
    })
    .from(privateClientOrders)
    .where(eq(privateClientOrders.id, orderId))
    .limit(1);

  if (!order) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Order not found' });
  }

  assertOrderPricingEditable(order, "change the order's pricing");

  // Check if override already exists
  const existing = await db.query.orderPricingOverrides.findFirst({
    where: { orderId },
  });

  if (existing) {
    // Update existing
    const [updated] = await db
      .update(orderPricingOverrides)
      .set({
        ...variables,
        notes: notes ?? existing.notes,
      })
      .where(eq(orderPricingOverrides.id, existing.id))
      .returning();

    return updated;
  }

  // Insert new
  const [created] = await db
    .insert(orderPricingOverrides)
    .values({
      orderId,
      ...variables,
      createdBy: user.id,
      notes,
    })
    .returning();

  return created;
});

export default orderOverrideCreate;
