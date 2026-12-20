import { TRPCError } from '@trpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';

import db from '@/database/client';
import { privateClientOrderItems } from '@/database/schema';
import { winePartnerProcedure } from '@/lib/trpc/procedures';

import logOrderItemChanges, {
  ITEM_ACTIVITY_ACTIONS,
  MONEY_FIELDS,
  itemFieldChanges,
} from '../utils/logOrderItemChanges';
import recalculateOrderTotals from '../utils/recalculateOrderTotals';

const updateItemSchema = z.object({
  itemId: z.string().uuid(),
  quantity: z.number().int().positive().optional(),
  pricePerCaseUsd: z.number().positive().optional(),
  notes: z.string().optional(),
});

/**
 * Update a line item in a private client order
 *
 * Partners can update items in their own orders that are in draft or revision_requested status.
 */
const itemsUpdate = winePartnerProcedure.input(updateItemSchema).mutation(async ({ input, ctx }) => {
  const { itemId, quantity, pricePerCaseUsd, notes } = input;
  const { partnerId } = ctx;

  // Fetch the item with its order
  const item = await db.query.privateClientOrderItems.findFirst({
    where: { id: itemId },
    with: {
      order: {
        columns: { id: true, partnerId: true, status: true },
      },
    },
  });

  if (!item) {
    throw new TRPCError({
      code: 'NOT_FOUND',
      message: 'Item not found',
    });
  }

  // Verify ownership
  if (item.order.partnerId !== partnerId) {
    throw new TRPCError({
      code: 'FORBIDDEN',
      message: 'You do not have permission to update this item',
    });
  }

  // Check order status allows editing
  const editableStatuses = ['draft', 'revision_requested'];
  if (!editableStatuses.includes(item.order.status)) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Cannot edit items in an order that has been submitted for review',
    });
  }

  // Build update object
  const updateData: {
    quantity?: number;
    pricePerCaseUsd?: number;
    totalUsd?: number;
    notes?: string;
    updatedAt: Date;
  } = {
    updatedAt: new Date(),
  };

  if (quantity !== undefined) {
    updateData.quantity = quantity;
  }

  if (pricePerCaseUsd !== undefined) {
    updateData.pricePerCaseUsd = pricePerCaseUsd;
  }

  if (notes !== undefined) {
    updateData.notes = notes;
  }

  // Calculate new total if quantity or price changed
  const newQuantity = quantity ?? item.quantity;
  const newPrice = pricePerCaseUsd ?? Number(item.pricePerCaseUsd);
  updateData.totalUsd = newQuantity * newPrice;

  // Update the item
  const [updatedItem] = await db
    .update(privateClientOrderItems)
    .set(updateData)
    .where(eq(privateClientOrderItems.id, itemId))
    .returning();

  // Recalculate order totals using partner settings
  await recalculateOrderTotals(item.order.id);

  if (updatedItem) {
    await logOrderItemChanges({
      orderId: item.order.id,
      userId: ctx.user.id,
      partnerId,
      itemId,
      action: ITEM_ACTIVITY_ACTIONS.updated,
      label: updatedItem.productName,
      changes: itemFieldChanges(item, updatedItem, MONEY_FIELDS),
    });
  }

  return updatedItem;
});

export default itemsUpdate;
