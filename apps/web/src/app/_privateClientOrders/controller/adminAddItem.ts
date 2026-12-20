import { TRPCError } from '@trpc/server';
import { eq } from 'drizzle-orm';

import db from '@/database/client';
import { privateClientOrderItems, privateClientOrders } from '@/database/schema';
import { adminProcedure } from '@/lib/trpc/procedures';

import addItemSchema from '../schemas/addItemSchema';
import assertOrderPricingEditable from '../utils/assertOrderPricingEditable';
import logOrderItemChanges, {
  ITEM_ACTIVITY_ACTIONS,
  MONEY_FIELDS,
  itemFieldChanges,
} from '../utils/logOrderItemChanges';
import matchStockLwin from '../utils/matchStockLwin';
import recalculateOrderTotals from '../utils/recalculateOrderTotals';
import requireNewLinePack from '../utils/requireNewLinePack';

/**
 * Admin add a line item to a private client order
 *
 * Admins can add items to any order. Order must be in editable status.
 * Automatically recalculates order totals.
 */
const adminAddItem = adminProcedure
  .input(addItemSchema)
  .mutation(async ({ ctx, input }) => {
    const { orderId, quantity, pricePerCaseUsd, ...itemData } = input;

    // Verify order exists
    const [order] = await db
      .select()
      .from(privateClientOrders)
      .where(eq(privateClientOrders.id, orderId));

    if (!order) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Order not found',
      });
    }

    // Only allow edits in draft or revision_requested status
    if (!['draft', 'revision_requested'].includes(order.status)) {
      throw new TRPCError({
        code: 'FORBIDDEN',
        message: 'Order cannot be modified in current status',
      });
    }

    assertOrderPricingEditable(order, 'add lines');

    // The pack sold: the caller's, else the LWIN18's; never a guessed twelve
    itemData.caseConfig = requireNewLinePack(itemData);

    /*
      A line without a real LWIN takes the code of the stock it will be picked
      from, so what is sold and what is picked are one code. Left empty when the
      match is not clear-cut; C&C sets it on the order.
    */
    if (!itemData.lwin) {
      const match = await matchStockLwin({
        productName: itemData.productName,
        vintage: itemData.vintage ?? null,
        bottleSize: itemData.bottleSize ?? null,
        caseConfig: itemData.caseConfig,
      });

      if (match) {
        itemData.lwin = match.lwin18;
        itemData.producer ??= match.producer ?? undefined;
      }
    }

    const totalUsd = quantity * pricePerCaseUsd;

    // Insert the item
    const [item] = await db
      .insert(privateClientOrderItems)
      .values({
        orderId,
        ...itemData,
        quantity,
        pricePerCaseUsd,
        totalUsd,
      })
      .returning();

    // Recalculate order totals
    await recalculateOrderTotals(orderId);

    if (item) {
      await logOrderItemChanges({
        orderId,
        userId: ctx.user.id,
        itemId: item.id,
        action: ITEM_ACTIVITY_ACTIONS.added,
        label: item.productName,
        changes: itemFieldChanges(null, item, MONEY_FIELDS),
      });
    }

    return item;
  });

export default adminAddItem;
