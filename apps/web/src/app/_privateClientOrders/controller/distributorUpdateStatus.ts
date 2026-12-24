import { TRPCError } from '@trpc/server';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';

import db from '@/database/client';
import {
  privateClientOrderActivityLogs,
  privateClientOrderStatus,
  privateClientOrders,
} from '@/database/schema';
import { distributorProcedure } from '@/lib/trpc/procedures';

import assertDistributorSku from '../utils/assertDistributorSku';
import distributorOrderView from '../utils/distributorOrderView';
import ensureClientVerified from '../utils/ensureClientVerified';
import paymentDateFromDay from '../utils/paymentDateFromDay';


type PrivateClientOrderStatus = (typeof privateClientOrderStatus.enumValues)[number];

/**
 * Valid status transitions for distributors
 *
 * New verification flow:
 * - City Drinks (CD): Requires verification - partner confirms → distributor verifies → payment
 * - The Bottle Store (TBS): No verification - straight to payment after admin assigns
 */
const distributorTransitions: Record<string, PrivateClientOrderStatus[]> = {
  // When awaiting distributor verification (CD only), use dedicated verification endpoint
  // Distributors can confirm client payment when awaiting
  awaiting_client_payment: ['client_paid'],
  // When client has paid, distributor raises PO to C&C
  client_paid: ['awaiting_distributor_payment'],
  awaiting_distributor_payment: ['distributor_paid'],
  // Payment may complete before delivery - allow delivery flow from payment statuses
  distributor_paid: ['with_distributor', 'out_for_delivery'],
  awaiting_partner_payment: ['with_distributor', 'out_for_delivery'],
  partner_paid: ['with_distributor', 'out_for_delivery'],
  // Distributor waits for C&C to mark stock_in_transit
  // When stock arrives at distributor (after C&C ships)
  stock_in_transit: ['with_distributor'],
  // When ready to deliver
  with_distributor: ['out_for_delivery'],
  // When delivered
  out_for_delivery: ['delivered'],
};

const updateStatusSchema = z.object({
  orderId: z.string().uuid(),
  status: z.enum([
    'awaiting_client_payment',
    'client_paid',
    'awaiting_distributor_payment',
    'distributor_paid',
    'stock_in_transit',
    'with_distributor',
    'out_for_delivery',
    'delivered',
  ]),
  notes: z.string().optional(),
  /** Client paid: the day the client paid (YYYY-MM-DD); today when left out */
  paidOn: z.string().optional(),
  /** Client paid: the distributor's invoice or receipt number for the payment */
  paymentReference: z.string().trim().max(120).optional(),
});

/**
 * Update order status - distributor actions
 *
 * Distributors can:
 * - Confirm client payment received
 * - Record payment to C&C
 * - Confirm stock receipt
 * - Start delivery
 * - Complete delivery
 *
 * Note: Client verification is now handled by ordersDistributorVerification
 */
const distributorUpdateStatus = distributorProcedure
  .input(updateStatusSchema)
  .mutation(async ({ input, ctx: { partnerId, user } }) => {
    const { orderId, status, notes, paidOn, paymentReference } = input;

    // Get current order
    const [orderResult] = await db
      .select({
        order: privateClientOrders,
      })
      .from(privateClientOrders)
      .where(
        and(
          eq(privateClientOrders.id, orderId),
          eq(privateClientOrders.distributorId, partnerId),
          // Only orders assigned to this distributor
          inArray(privateClientOrders.status, [
            'cc_approved',
            'awaiting_partner_verification',
            'awaiting_distributor_verification',
            'verification_suspended',
            'awaiting_client_payment',
            'client_paid',
            'awaiting_distributor_payment',
            'distributor_paid',
            'awaiting_partner_payment',
            'partner_paid',
            'stock_in_transit',
            'with_distributor',
            'out_for_delivery',
          ]),
        ),
      );

    if (!orderResult) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Order not found or not accessible',
      });
    }

    const order = orderResult.order;

    // Validate transition
    const allowedTransitions = distributorTransitions[order.status] ?? [];

    if (!allowedTransitions.includes(status)) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: `Cannot transition from ${order.status} to ${status}`,
      });
    }

    // Client paid: when the client paid and against which invoice, so collection
    // and C&C's payment request can rely on the portal instead of chat
    let clientPaidAt: Date | null = null;
    if (status === 'client_paid') {
      if (!paymentReference || paymentReference.length < 2) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Enter your invoice or receipt number for the client payment.',
        });
      }
      clientPaidAt = paidOn ? paymentDateFromDay(paidOn) : new Date();
      if (!clientPaidAt) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'The payment date must be today or earlier.',
        });
      }

      // The distributor's bundle SKU must be on the order (City Drinks)
      await assertDistributorSku(orderId);

      // No invoice needed here: a client who pays in advance is only invoiced once the
      // order is delivered, so the distributor uploads it whenever it is issued
    }

    // Build update data with timestamp
    const updateData: Partial<typeof privateClientOrders.$inferInsert> = {
      status,
      distributorNotes: notes ?? order.distributorNotes,
      updatedAt: new Date(),
    };

    // Add specific timestamp based on status
    const now = new Date();
    if (status === 'client_paid') {
      updateData.clientPaidAt = clientPaidAt ?? now;
      updateData.clientPaymentReference = paymentReference;
      updateData.clientPaymentConfirmedBy = user.id;
    } else if (status === 'distributor_paid') {
      updateData.distributorPaidAt = now;
    } else if (status === 'with_distributor') {
      updateData.stockReceivedAt = now;
    } else if (status === 'out_for_delivery') {
      updateData.outForDeliveryAt = now;
    } else if (status === 'delivered') {
      updateData.deliveredAt = now;
    }

    // Update order
    const [updatedOrder] = await db
      .update(privateClientOrders)
      .set(updateData)
      .where(
        and(
          eq(privateClientOrders.id, orderId),
          eq(privateClientOrders.distributorId, partnerId),
          // Only if nobody moved the order in the meantime (e.g. C&C cancelled it)
          eq(privateClientOrders.status, order.status),
        ),
      )
      .returning();

    if (!updatedOrder) {
      throw new TRPCError({
        code: 'CONFLICT',
        message: 'This order was updated by someone else. Refresh and try again.',
      });
    }

    // Ensure client contact is marked as CD-verified on delivery
    if (status === 'delivered') {
      await ensureClientVerified(order.clientId);
    }

    // Log activity
    await db.insert(privateClientOrderActivityLogs).values({
      orderId,
      userId: user.id,
      partnerId,
      action: `Status changed to ${status}`,
      previousStatus: order.status,
      newStatus: status,
      notes:
        status === 'client_paid' && clientPaidAt
          ? [
              `Client paid on ${clientPaidAt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Dubai' })} · ref ${paymentReference}`,
              notes,
            ]
              .filter(Boolean)
              .join(' · ')
          : notes,
    });

    /*
      No Zoho invoice is raised here. PCOs are invoiced by hand, line by line,
      once delivered (Manual invoicing), and the zoho-create-invoice job never
      produced a valid invoice, so switching it on would now double-invoice.
    */

    // Without C&C's own notes and its payment to the partner
    return updatedOrder ? distributorOrderView(updatedOrder) : updatedOrder;
  });

export default distributorUpdateStatus;
