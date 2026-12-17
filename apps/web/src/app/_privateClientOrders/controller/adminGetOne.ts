import { TRPCError } from '@trpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';

import getCellarMemberPCOVariables from '@/app/_pricing/data/getCellarMemberPCOVariables';
import {
  getOrderPCOVariables,
  getOrderPricingOverrides,
} from '@/app/_pricing/data/getOrderPricingOverrides';
import { getPCOVariables } from '@/app/_pricing/data/getPricingConfig';
import db from '@/database/client';
import {
  cellarReleaseRequests,
  partners,
  privateClientContacts,
  privateClientOrderActivityLogs,
  privateClientOrderItems,
  privateClientOrders,
  users,
} from '@/database/schema';
import { wmsOperatorProcedure } from '@/lib/trpc/procedures';

import getFeedBundleSku from '../data/getFeedBundleSku';

/**
 * Get a single private client order by ID for admin view
 *
 * Returns the full order with all line items and related data.
 * Admins can view any order regardless of partner ownership.
 */
const adminGetOne = wmsOperatorProcedure
  .input(z.object({ id: z.string().uuid() }))
  .query(async ({ input, ctx }) => {
    /*
      The warehouse login sees what picking and dispatch need (client name and
      address, lines, quantities) but not C&C's rates and margin or the
      client's phone and email. That login is shared on the floor and opened
      with a PIN, so it is treated as the least trusted staff account.
    */
    const isOperator = ctx.user.role !== 'admin';

    // Get the order with partner info
    const [orderResult] = await db
      .select({
        order: privateClientOrders,
        partner: {
          id: partners.id,
          businessName: partners.businessName,
          contactEmail: partners.businessEmail,
          logoUrl: partners.logoUrl,
          brandColor: partners.brandColor,
        },
        client: {
          id: privateClientContacts.id,
          name: privateClientContacts.name,
          email: privateClientContacts.email,
          phone: privateClientContacts.phone,
          addressLine1: privateClientContacts.addressLine1,
          addressLine2: privateClientContacts.addressLine2,
          city: privateClientContacts.city,
          stateProvince: privateClientContacts.stateProvince,
          postalCode: privateClientContacts.postalCode,
          country: privateClientContacts.country,
          // What decides whether assigning a distributor needs the two
          // verification steps, so the order screen can show and set it.
          cityDrinksVerifiedAt: privateClientContacts.cityDrinksVerifiedAt,
        },
      })
      .from(privateClientOrders)
      .leftJoin(partners, eq(privateClientOrders.partnerId, partners.id))
      .leftJoin(
        privateClientContacts,
        eq(privateClientOrders.clientId, privateClientContacts.id),
      )
      .where(eq(privateClientOrders.id, input.id));

    if (!orderResult) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Order not found',
      });
    }

    // Get all line items for this order
    const items = await db
      .select()
      .from(privateClientOrderItems)
      .where(eq(privateClientOrderItems.orderId, input.id))
      .orderBy(privateClientOrderItems.createdAt);

    // Get distributor info if set
    let distributor = null;
    if (orderResult.order.distributorId) {
      const [distResult] = await db
        .select({
          id: partners.id,
          businessName: partners.businessName,
          logoUrl: partners.logoUrl,
          brandColor: partners.brandColor,
          requiresClientVerification: partners.requiresClientVerification,
          requiresOrderSku: partners.requiresOrderSku,
        })
        .from(partners)
        .where(eq(partners.id, orderResult.order.distributorId));
      distributor = distResult ?? null;
    }

    // What the distributor's own feed says this order's bundle SKU is, so a
    // typed SKU that disagrees with their system shows on the order
    const feedBundle =
      !distributor || distributor.requiresOrderSku
        ? await getFeedBundleSku(
            orderResult.order.orderNumber,
            orderResult.order.distributorId,
          ).catch(() => null)
        : null;

    // Get activity logs with user info
    const activityLogs = await db
      .select({
        log: privateClientOrderActivityLogs,
        user: {
          id: users.id,
          name: users.name,
          email: users.email,
        },
        partner: {
          id: partners.id,
          businessName: partners.businessName,
        },
      })
      .from(privateClientOrderActivityLogs)
      .leftJoin(users, eq(privateClientOrderActivityLogs.userId, users.id))
      .leftJoin(partners, eq(privateClientOrderActivityLogs.partnerId, partners.id))
      .where(eq(privateClientOrderActivityLogs.orderId, input.id))
      .orderBy(privateClientOrderActivityLogs.createdAt);

    /*
      The Private Cellar release this order delivers, if any. The wine is the
      member's own, so the team needs to see that before invoicing it.
    */
    const [cellarRelease] = await db
      .select({
        id: cellarReleaseRequests.id,
        requestNumber: cellarReleaseRequests.requestNumber,
        totalCostUsd: cellarReleaseRequests.totalCostUsd,
      })
      .from(cellarReleaseRequests)
      .where(eq(cellarReleaseRequests.privateClientOrderId, input.id))
      .limit(1);

    /*
      The C&C margin as configured for this order. Working it back out of the
      rounded totals gave 4.8978 for a margin keyed as 4.8976.
    */
    const globalVariables = await getPCOVariables().catch(() => null);
    const pricingVariables = globalVariables
      ? await getOrderPCOVariables(
          input.id,
          orderResult.order.partnerId ?? null,
          globalVariables,
        ).catch(() => null)
      : null;

    /* A Private Cellar member's order is priced off their cellar rate card */
    const memberRates = orderResult.order.partnerId
      ? await getCellarMemberPCOVariables(orderResult.order.partnerId).catch(
          () => null,
        )
      : null;

    const client = orderResult.client && isOperator
      ? { ...orderResult.client, email: null, phone: null }
      : orderResult.client;

    return {
      ...orderResult.order,
      ...(isOperator ? { clientEmail: null, clientPhone: null } : {}),
      cellarRelease: cellarRelease ?? null,
      /* 'house' or 'bespoke' when the rates come from a cellar rate card */
      cellarRateSource: isOperator ? null : (memberRates?.source ?? null),
      ccMarginPercent: isOperator ? null : (pricingVariables?.ccMarginPercent ?? null),
      /* Every rate the order is priced at, and whether they are its own */
      pricingVariables: isOperator ? null : pricingVariables,
      /* Rates set for this order alone, rather than a snapshot of standard ones */
      hasPricingOverride: await getOrderPricingOverrides(input.id)
        .then(
          (row) =>
            row?.notes === 'Set on the order' ||
            row?.notes === 'Bespoke pricing set during approval',
        )
        .catch(() => false),
      partner: orderResult.partner,
      distributor,
      feedBundle,
      client,
      items,
      activityLogs: activityLogs.map((row) => ({
        ...row.log,
        user: row.user,
        partner: row.partner,
      })),
    };
  });

export default adminGetOne;
