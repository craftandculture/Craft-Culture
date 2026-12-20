import { TRPCError } from '@trpc/server';

import type { privateClientOrderStatus } from '@/database/schema';

import { CLAIM } from './planZohoSalesOrder';

type OrderStatus = (typeof privateClientOrderStatus.enumValues)[number];

/**
 * Statuses from the client's payment onwards: the client has paid against the
 * proforma, so the order's lines and prices are settled
 */
const PAID_OR_LATER_STATUSES: readonly OrderStatus[] = [
  'client_paid',
  'awaiting_distributor_payment',
  'distributor_paid',
  'awaiting_partner_payment',
  'partner_paid',
  'scheduling_delivery',
  'delivery_scheduled',
  'stock_in_transit',
  'with_distributor',
  'out_for_delivery',
  'delivered',
];

/**
 * Refuse a change to an order's lines, prices or distributor once it is settled
 *
 * Once the Zoho sales order is raised, or the client has paid, the order's
 * figures are what Zoho and the client hold. Changing them here moved the PCO
 * total, the proforma and the distributor view while the sales order and the
 * invoice stayed as they were, and nothing flagged the difference.
 *
 * @example
 *   assertOrderPricingEditable(order, 'change quantities or prices');
 *
 * @param order - The order's status and linked sales order
 * @param action - What the caller tried to do, for the message
 * @throws TRPCError BAD_REQUEST when the order is settled
 */
const assertOrderPricingEditable = (
  order: { status: string; zohoSalesOrderId?: string | null },
  action: string,
) => {
  if (order.zohoSalesOrderId === CLAIM) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: `A Zoho sales order is being raised for this order, so you cannot ${action} now. Try again once it has finished.`,
    });
  }

  if (order.zohoSalesOrderId) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: `A Zoho sales order has been raised for this order, so you cannot ${action}. Unlink the Zoho sales order and void it in Zoho first, then raise a new one after the change.`,
    });
  }

  if ((PAID_OR_LATER_STATUSES as readonly string[]).includes(order.status)) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: `The client has already paid for this order, so you cannot ${action}. Correct the order's status first if the change is genuinely needed.`,
    });
  }
};

export default assertOrderPricingEditable;
