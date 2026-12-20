import { TRPCError } from '@trpc/server';
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';

import generateOrderNumber from '@/app/_privateClientOrders/utils/generateOrderNumber';
import { lwinPakKeyOf } from '@/app/_wms/utils/lwinPakKey';
import db from '@/database/client';
import {
  type CellarReleaseRequest,
  cellarReleaseRequestItems,
  cellarReleaseRequests,
  partners,
  privateClientOrderItems,
  privateClientOrders,
} from '@/database/schema';

import getLotValuePerBottle from './getLotValuePerBottle';
import getMemberValuePerBottle from './getMemberValuePerBottle';
import getReleaseDeliveryDetails from './getReleaseDeliveryDetails';
import settleReleaseOrderPricing from './settleReleaseOrderPricing';
import buildReleaseDeliveryNotes from '../utils/buildReleaseDeliveryNotes';
import releaseLineQuantity from '../utils/releaseLineQuantity';

type ReleaseLine = typeof cellarReleaseRequestItems.$inferSelect;

/**
 * Confirm a quoted release and raise its private client order
 *
 * Shared by the member's Accept and staff confirming on the member's behalf, so
 * the two can never raise different orders for the same agreement.
 *
 * From this point fulfilment is the existing private client order: dispatch,
 * delivery notes and invoicing already know how to handle one, and a second
 * path would be a second set of bugs.
 *
 * When the Zoho order already exists, because the team raised it before the
 * member pressed Accept, the PCO is linked to it, so the button that raises a
 * sales order refuses to raise a second. When the team also raised that PCO by
 * hand, the release is linked to it and nothing new is raised.
 *
 * @example
 *   const order = await raiseReleaseOrder({
 *     request,
 *     lines,
 *     confirmedBy,
 *     salesOrder: null,
 *   });
 *
 * @param params.request - The quoted release
 * @param params.lines - Its wines
 * @param params.confirmedBy - The user confirming: the member, or staff
 * @param params.salesOrder - The Zoho order already carrying the wine, if any
 * @returns The order raised
 */
const raiseReleaseOrder = async ({
  request,
  lines,
  confirmedBy,
  salesOrder,
}: {
  request: CellarReleaseRequest;
  lines: ReleaseLine[];
  confirmedBy: string;
  salesOrder: {
    zohoSalesOrderId: string;
    salesOrderNumber: string;
    linkedOrderId: string | null;
  } | null;
}) => {
  const [owner] = await db
    .select({
      businessName: partners.businessName,
      businessPhone: partners.businessPhone,
    })
    .from(partners)
    .where(eq(partners.id, request.partnerId))
    .limit(1);

  const memberName = owner?.businessName ?? 'Private Cellar member';

  /*
    The wine's commercial invoice value, the same figure the release quote
    takes duty on. The member owes nothing for it, but the order's duty,
    margins and VAT are all built off the wine's price, so each line carries
    it and the order charges only what sits on top.
  */
  const valueByLwin = await getMemberValuePerBottle(
    request.partnerId,
    [...new Set(lines.map((line) => line.lwin18))],
    { sharedFallback: true },
  );

  /* Each bottle at its own lot's cost, as the quote valued it */
  const lotValues = await getLotValuePerBottle(lines.map((line) => line.stockId));

  /*
    The person at the door. For a gift that is the recipient, and the
    distributor checks their age and ID, so the order names them — with the
    member alongside, so nobody mistakes whose wine it is.
  */
  const details = (await getReleaseDeliveryDetails([request.id])).get(
    request.id,
  );
  const isGift = details?.isGift === true && Boolean(details.recipientName);

  const bottles = lines.reduce((sum, line) => sum + line.bottles, 0);

  /* Wines no value was found for, raised at zero and named on the order */
  const unvaluedLines: string[] = [];

  /*
    One transaction, and the request is claimed before anything is raised.
    A double click, or a withdraw landing at the same moment, finds nothing
    to claim and stops — otherwise one delivery raised two orders.
  */
  const order = await db.transaction(async (tx) => {
    const now = new Date();

    const [claimed] = await tx
      .update(cellarReleaseRequests)
      .set({
        status: 'confirmed',
        confirmedAt: now,
        confirmedBy,
        updatedAt: now,
      })
      .where(
        and(
          eq(cellarReleaseRequests.id, request.id),
          eq(cellarReleaseRequests.status, 'under_review'),
          isNotNull(cellarReleaseRequests.quotedAt),
          isNull(cellarReleaseRequests.privateClientOrderId),
        ),
      )
      .returning({ id: cellarReleaseRequests.id });

    if (!claimed) {
      throw new TRPCError({
        code: 'CONFLICT',
        message:
          'This request has just changed. Please refresh to see where it stands.',
      });
    }

    const linkedOrderId = salesOrder?.linkedOrderId;

    if (linkedOrderId) {
      const [linked] = await tx
        .select({
          id: privateClientOrders.id,
          orderNumber: privateClientOrders.orderNumber,
        })
        .from(privateClientOrders)
        .where(eq(privateClientOrders.id, linkedOrderId))
        .limit(1);

      if (!linked) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'The order raised for this delivery could not be found.',
        });
      }

      await tx
        .update(cellarReleaseRequests)
        .set({ privateClientOrderId: linked.id })
        .where(eq(cellarReleaseRequests.id, request.id));

      return linked;
    }

    const yearStart = `PCO-${now.getFullYear()}-`;

    const [lastOrder] = await tx
      .select({ orderNumber: privateClientOrders.orderNumber })
      .from(privateClientOrders)
      .where(sql`${privateClientOrders.orderNumber} LIKE ${yearStart + '%'}`)
      .orderBy(sql`${privateClientOrders.orderNumber} DESC`)
      .limit(1);

    const nextSequence = lastOrder?.orderNumber
      ? parseInt(lastOrder.orderNumber.split('-')[2] ?? '0', 10) + 1
      : 1;

    const [created] = await tx
      .insert(privateClientOrders)
      .values({
        orderNumber: generateOrderNumber(nextSequence),
        // The member's own wine coming to them: delivered, not sold
        orderKind: 'owner_delivery',
        /*
          Raised under the member. It is their wine and their value chain
          (their cellar rate card), not C&C's, so the order is theirs.
        */
        partnerId: request.partnerId,
        clientName: isGift
          ? `${details?.recipientName} (gift from ${memberName})`
          : memberName,
        clientPhone: isGift
          ? (details?.recipientPhone ?? null)
          : (owner?.businessPhone ?? null),
        clientAddress: request.deliveryAddress ?? null,
        deliveryNotes: buildReleaseDeliveryNotes({
          memberNotes: request.memberNotes,
          details,
          memberName,
        }),
        status: 'cc_approved',
        /*
          The goods are already the member's, so nothing is being sold. What
          is owed is the cost of getting them out: clearance and delivery.
        */
        subtotalUsd: 0,
        dutyUsd: request.clearanceCostUsd ?? 0,
        logisticsUsd: request.deliveryCostUsd ?? 0,
        totalUsd: request.totalCostUsd ?? 0,
        itemCount: lines.length,
        caseCount: bottles,
        ...(salesOrder
          ? {
              zohoSalesOrderId: salesOrder.zohoSalesOrderId,
              zohoSalesOrderNumber: salesOrder.salesOrderNumber,
              zohoSalesOrderCreatedAt: now,
            }
          : {}),
      })
      .returning({
        id: privateClientOrders.id,
        orderNumber: privateClientOrders.orderNumber,
      });

    if (!created) {
      throw new TRPCError({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Could not raise the order',
      });
    }

    await tx.insert(privateClientOrderItems).values(
      lines.map((line) => {
        const pack = releaseLineQuantity({
          bottles: line.bottles,
          caseConfig: line.caseConfig,
        });
        const perBottle =
          (line.stockId ? lotValues.get(line.stockId) : undefined) ??
          valueByLwin.get(lwinPakKeyOf(line.lwin18)) ??
          0;
        const pricePerCaseUsd =
          Math.round(perBottle * pack.caseConfig * 100) / 100;

        /*
          No value means no duty basis. Raised at zero rather than refusing the
          member's Accept, but named: on the order's timeline, and on the
          sales order, which asks for a price before it goes to Zoho.
        */
        if (!(perBottle > 0)) {
          unvaluedLines.push(
            `${line.productName}${line.vintage ? ` ${line.vintage}` : ''}`,
          );
        }

        return {
        orderId: created.id,
        productName: line.productName,
        vintage: line.vintage ? String(line.vintage) : null,
        lwin: line.lwin18,
        bottleSize: line.bottleSize,
        /*
          Counted in the pack sold, as every PCO line is: whole cases go out
          as cases and anything else as single bottles (a pack of one), so
          one bottle of a 6-pack is not raised as a case of six.
        */
        ...pack,
        /*
          The parcel the member chose, carried through so the pick is against
          their bottles rather than any bottles of the same wine.
        */
        sourceStockId: line.stockId,
        sourceLotNumber: line.lotNumber,
        /*
          The wine's value, so the value chain is built off it. The member
          already owns the wine: the order is an owner delivery, so the
          client total leaves this out.
        */
        pricePerCaseUsd,
        totalUsd: Math.round(pricePerCaseUsd * pack.quantity * 100) / 100,
        };
      }),
    );

    await tx
      .update(cellarReleaseRequests)
      .set({ privateClientOrderId: created.id })
      .where(eq(cellarReleaseRequests.id, request.id));

    return created;
  });

  /*
    Priced off the member's rate card once the lines exist, frozen as it was
    at accept, and held to the total the member accepted (see
    settleReleaseOrderPricing). Only for an order raised here: one the team
    raised by hand is left as it was. Never throws: the Accept has happened.
  */
  if (!salesOrder?.linkedOrderId) {
    await settleReleaseOrderPricing({
      orderId: order.id,
      request,
      confirmedBy,
      unvaluedLines,
    });
  }

  return { ...order, bottles };
};

export default raiseReleaseOrder;
