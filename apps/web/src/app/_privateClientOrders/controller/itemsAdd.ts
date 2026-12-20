import { TRPCError } from '@trpc/server';
import { and, eq } from 'drizzle-orm';

import db from '@/database/client';
import { privateClientOrderItems, privateClientOrders } from '@/database/schema';
import { winePartnerProcedure } from '@/lib/trpc/procedures';

import addItemSchema from '../schemas/addItemSchema';
import logOrderItemChanges, {
  ITEM_ACTIVITY_ACTIONS,
  MONEY_FIELDS,
  itemFieldChanges,
} from '../utils/logOrderItemChanges';
import matchStockLwin from '../utils/matchStockLwin';
import recalculateOrderTotals from '../utils/recalculateOrderTotals';
import requireNewLinePack from '../utils/requireNewLinePack';

/**
 * Add a line item to a private client order
 *
 * Only the owning wine partner can add items. Order must be in draft status.
 * Automatically recalculates order totals.
 */
const itemsAdd = winePartnerProcedure
  .input(addItemSchema)
  .mutation(async ({ input, ctx: { partnerId, user } }) => {
    const { orderId, quantity, pricePerCaseUsd, ...itemData } = input;

    // Verify order exists, belongs to this partner, and is editable
    const [order] = await db
      .select()
      .from(privateClientOrders)
      .where(
        and(
          eq(privateClientOrders.id, orderId),
          eq(privateClientOrders.partnerId, partnerId),
        ),
      );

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
        userId: user.id,
        partnerId,
        itemId: item.id,
        action: ITEM_ACTIVITY_ACTIONS.added,
        label: item.productName,
        changes: itemFieldChanges(null, item, MONEY_FIELDS),
      });
    }

    return item;
  });

export default itemsAdd;
