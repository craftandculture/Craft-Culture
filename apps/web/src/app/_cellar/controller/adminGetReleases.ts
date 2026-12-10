import { desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';

import { lwinPakKeyOf } from '@/app/_wms/utils/lwinPakKey';
import db from '@/database/client';
import {
  cellarReleaseRequestItems,
  cellarReleaseRequests,
  partners,
  privateClientOrders,
} from '@/database/schema';
import { staffAdminProcedure } from '@/lib/trpc/procedures';

import backfillReleaseItems from '../data/backfillReleaseItems';
import getLotValuePerBottle from '../data/getLotValuePerBottle';
import getMemberValuePerBottle from '../data/getMemberValuePerBottle';
import getReleaseDeliveryDetails from '../data/getReleaseDeliveryDetails';
import computeReleaseQuote from '../utils/computeReleaseQuote';

/**
 * Release requests across every member
 *
 * Drafts are excluded unless asked for: a member part-way through choosing
 * wines has not asked us for anything, and a queue that shows unfinished
 * baskets trains people to ignore it.
 */
const adminGetReleases = staffAdminProcedure
  .input(
    z
      .object({
        status: z
          .enum([
            'all',
            'open',
            'submitted',
            'under_review',
            'revision_requested',
            'confirmed',
            'cancelled',
          ])
          .default('open'),
      })
      .optional(),
  )
  .query(async ({ input }) => {
    const status = input?.status ?? 'open';

    const rows = await db
      .select({
        request: cellarReleaseRequests,
        partnerName: partners.businessName,
        partnerType: partners.type,
        /* The PCO the release became, so the two can be found from each other */
        orderNumber: privateClientOrders.orderNumber,
        zohoSalesOrderNumber: privateClientOrders.zohoSalesOrderNumber,
      })
      .from(cellarReleaseRequests)
      .leftJoin(partners, eq(partners.id, cellarReleaseRequests.partnerId))
      .leftJoin(
        privateClientOrders,
        eq(privateClientOrders.id, cellarReleaseRequests.privateClientOrderId),
      )
      .where(
        status === 'all'
          ? undefined
          : status === 'open'
            ? inArray(cellarReleaseRequests.status, [
                'submitted',
                'under_review',
                'revision_requested',
              ])
            : eq(cellarReleaseRequests.status, status),
      )
      .orderBy(desc(cellarReleaseRequests.submittedAt))
      .limit(100);

    if (rows.length === 0) return { requests: [] };

    const items = await db
      .select()
      .from(cellarReleaseRequestItems)
      .where(
        inArray(
          cellarReleaseRequestItems.requestId,
          rows.map((row) => row.request.id),
        ),
      )
      .orderBy(cellarReleaseRequestItems.productName);

    const byRequest = new Map<string, typeof items>();

    for (const item of items) {
      byRequest.set(item.requestId, [
        ...(byRequest.get(item.requestId) ?? []),
        item,
      ]);
    }

    /*
      Duty is a percentage of what the goods are worth, so the quote needs a
      value per bottle. Resolved the way the Pricing Manager resolves it —
      the pricing record first, the most recent shipment line behind it — so a
      release is valued the same way everything else in the platform is.
    */
    /*
      Repairs lines the merge bug wrote without their identity, and returns the
      open-bottle counts the repack check needs. Shared with the member's view,
      which was showing NV where this one showed the real vintage.
    */
    const openByStock = await backfillReleaseItems(items);

    /* Preferred day and gift recipient, read behind a guard */
    const detailsByRequest = await getReleaseDeliveryDetails(
      rows.map((row) => row.request.id),
    );

    /*
      Each request arrives with the figures its member's own rate card
      produces, so pricing is a review rather than an act of arithmetic — and
      two people quoting the same basket cannot reach different numbers.
    */
    const requests = await Promise.all(
      rows.map(async (row) => {
        const items = byRequest.get(row.request.id) ?? [];

        /*
          Valued as the member holds it: wine they bought from us at what they
          paid, so the goods value they are shown is never our cost.
        */
        const costByLwin = await getMemberValuePerBottle(
          row.request.partnerId,
          [...new Set(items.map((item) => item.lwin18))],
          { sharedFallback: true },
        );

        /* Each bottle at its own lot's cost first; the wine-wide figure behind it */
        const lotValues = await getLotValuePerBottle(
          items.map((item) => item.stockId),
        );

        const suggested = await computeReleaseQuote(
          row.request.partnerId,
          items.map((item) => ({
            bottles: item.bottles,
            caseConfig: item.caseConfig,
            openBottles: item.stockId
              ? (openByStock.get(item.stockId) ?? 0)
              : 0,
            costPerBottle:
              (item.stockId ? lotValues.get(item.stockId) : undefined) ??
              costByLwin.get(lwinPakKeyOf(item.lwin18)) ??
              null,
          })),
        );

        return {
          ...row.request,
          partnerName: row.partnerName,
          partnerType: row.partnerType,
          orderNumber: row.orderNumber,
          zohoSalesOrderNumber: row.zohoSalesOrderNumber,
          items,
          suggested,
          delivery: detailsByRequest.get(row.request.id) ?? null,
        };
      }),
    );

    return { requests };
  });

export default adminGetReleases;
