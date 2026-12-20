import { TRPCError } from '@trpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';

import db from '@/database/client';
import {
  orderPricingOverrides,
  privateClientOrderActivityLogs,
  privateClientOrders,
} from '@/database/schema';
import { adminProcedure } from '@/lib/trpc/procedures';

import assertOrderPricingEditable from '../utils/assertOrderPricingEditable';
import recalculateOrderTotals from '../utils/recalculateOrderTotals';

const percent = z.number().min(0).max(100);

// A margin is taken off the price (price ÷ (1 − margin)), so 100% would divide by zero
const marginPercent = z.number().min(0).lt(100, 'A margin must be below 100%');

/** Marks an override set by hand, so approval does not replace it with standard rates */
export const MANUAL_PRICING_NOTE = 'Set on the order';

/**
 * Override one order's margins and tax rates, or put it back on standard rates
 *
 * The pricing variables in admin stay the default; this is for the order that
 * needs different figures — a negotiated margin, a duty rate that does not
 * apply. The order keeps its override until it is reset, and its totals are
 * recalculated from the new figures straight away. The figures before the
 * change go into the activity log.
 */
const adminSetPricing = adminProcedure
  .input(
    z.discriminatedUnion('mode', [
      z.object({
        mode: z.literal('override'),
        orderId: z.string().uuid(),
        ccMarginPercent: marginPercent,
        importDutyPercent: percent,
        transferCostPercent: percent,
        distributorMarginPercent: marginPercent,
        vatPercent: percent,
        /** Dollars per bottle; 0 waives it */
        handlingPerBottleUsd: z.number().min(0).max(1000),
      }),
      z.object({ mode: z.literal('standard'), orderId: z.string().uuid() }),
    ]),
  )
  .mutation(async ({ ctx, input }) => {
    const [order] = await db
      .select({
        id: privateClientOrders.id,
        status: privateClientOrders.status,
        zohoSalesOrderId: privateClientOrders.zohoSalesOrderId,
      })
      .from(privateClientOrders)
      .where(eq(privateClientOrders.id, input.orderId))
      .limit(1);

    if (!order) {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'Order not found' });
    }

    assertOrderPricingEditable(order, "change the order's pricing");

    const [before] = await db
      .select()
      .from(orderPricingOverrides)
      .where(eq(orderPricingOverrides.orderId, input.orderId))
      .limit(1);

    if (input.mode === 'standard') {
      /*
        Only the percentages go back to standard. The row also holds the
        handling and the distributor's logistics frozen at approval (the
        logistics in a column only raw SQL reaches), and deleting the row
        threw those away, so the order repriced at whatever the live rate card
        said that day. Nulled percentages fall through to the partner's or
        the global rates, as getOrderPCOVariables reads them.
      */
      if (before) {
        await db
          .update(orderPricingOverrides)
          .set({
            ccMarginPercent: null,
            importDutyPercent: null,
            transferCostPercent: null,
            distributorMarginPercent: null,
            vatPercent: null,
            notes: 'Standard rates; handling and logistics as frozen at approval',
          })
          .where(eq(orderPricingOverrides.orderId, input.orderId));
      }
    } else {
      const { mode: _mode, orderId, ...variables } = input;

      await db
        .insert(orderPricingOverrides)
        .values({
          orderId,
          ...variables,
          createdBy: ctx.user.id,
          notes: MANUAL_PRICING_NOTE,
        })
        .onConflictDoUpdate({
          target: orderPricingOverrides.orderId,
          set: { ...variables, notes: MANUAL_PRICING_NOTE },
        });
    }

    await recalculateOrderTotals(input.orderId);

    await db.insert(privateClientOrderActivityLogs).values({
      orderId: input.orderId,
      userId: ctx.user.id,
      action: 'pricing_updated',
      notes:
        input.mode === 'standard'
          ? 'Pricing put back on standard rates'
          : `Pricing overridden: C&C ${input.ccMarginPercent}%, duty ${input.importDutyPercent}%, transfer ${input.transferCostPercent}%, distributor ${input.distributorMarginPercent}%, VAT ${input.vatPercent}%, handling $${input.handlingPerBottleUsd}/btl`,
      metadata: {
        before: before
          ? {
              ccMarginPercent: before.ccMarginPercent,
              importDutyPercent: before.importDutyPercent,
              transferCostPercent: before.transferCostPercent,
              distributorMarginPercent: before.distributorMarginPercent,
              vatPercent: before.vatPercent,
              handlingPerBottleUsd: before.handlingPerBottleUsd,
            }
          : null,
      },
    });

    return { mode: input.mode };
  });

export default adminSetPricing;
