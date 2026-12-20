import { eq } from 'drizzle-orm';

import getCellarMemberPCOVariables from '@/app/_pricing/data/getCellarMemberPCOVariables';
import setOrderLogisticsSnapshot from '@/app/_pricing/data/setOrderLogisticsSnapshot';
import loadOrderPCOVariables from '@/app/_privateClientOrders/utils/loadOrderPCOVariables';
import recalculateOrderTotals from '@/app/_privateClientOrders/utils/recalculateOrderTotals';
import db from '@/database/client';
import {
  type CellarReleaseRequest,
  orderPricingOverrides,
  privateClientOrderActivityLogs,
  privateClientOrders,
} from '@/database/schema';
import { DEFAULT_EXCHANGE_RATES } from '@/lib/pricing/defaults';
import logger from '@/utils/logger';

import reconcileReleaseTotal from '../utils/reconcileReleaseTotal';

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * Price a release order as the member accepted it
 *
 * The order is raised `cc_approved`, past the approval that freezes an order's
 * rates (`ordersApprove`), so it must freeze them here: the member's release
 * rate card as it stands at accept, margins, duty, VAT, handling and the
 * distributor's logistics, as an order override. Without it every later
 * recalculation read the live card, and a card edited in between repriced an
 * agreed delivery.
 *
 * Then the chain is worked out (`recalculateOrderTotals`) and the order's total
 * is put back to what the member accepted (`request.totalCostUsd`). The chain
 * alone dropped the drive, any repack, any additional charge and every figure
 * staff set by hand on the quote, so the PCO, its proforma and the distributor
 * billed a different total from the one the member agreed. The order header
 * has no column for charges outside the chain, so they ride in its logistics
 * figure; the difference and what it is made of go to the order's timeline
 * (staff only).
 *
 * Never throws: the member's Accept has already happened. A failure is logged
 * and the order keeps the quote's figures it was raised with.
 *
 * @example
 *   await settleReleaseOrderPricing({ orderId, request, confirmedBy, unvaluedLines: [] });
 *
 * @param params.orderId - The order raised for the release
 * @param params.request - The release as quoted and accepted
 * @param params.confirmedBy - Who accepted: the member, or staff for them
 * @param params.unvaluedLines - Wines no value was found for (lines at zero)
 */
const settleReleaseOrderPricing = async ({
  orderId,
  request,
  confirmedBy,
  unvaluedLines,
}: {
  orderId: string;
  request: CellarReleaseRequest;
  confirmedBy: string;
  unvaluedLines: string[];
}) => {
  try {
    /* 1. Freeze the rate card the member accepted against */
    const card = await getCellarMemberPCOVariables(request.partnerId);
    const variables =
      card?.variables ?? (await loadOrderPCOVariables(orderId, request.partnerId));

    if (variables) {
      await db
        .insert(orderPricingOverrides)
        .values({
          orderId,
          ccMarginPercent: variables.ccMarginPercent,
          importDutyPercent: variables.importDutyPercent,
          transferCostPercent: variables.transferCostPercent,
          distributorMarginPercent: variables.distributorMarginPercent,
          vatPercent: variables.vatPercent,
          handlingPerBottleUsd: variables.handlingPerBottleUsd ?? 0,
          createdBy: confirmedBy,
          notes: card
            ? `Release rate card snapshot at accept (${card.version})`
            : 'Standard pricing snapshot at accept',
        })
        .onConflictDoNothing({ target: orderPricingOverrides.orderId });

      await setOrderLogisticsSnapshot(
        orderId,
        variables.distributorLogisticsPerBottleUsd ?? 0,
      );
    }

    /* 2. The wine's chain off that card */
    await recalculateOrderTotals(orderId);

    const [chain] = await db
      .select({
        totalUsd: privateClientOrders.totalUsd,
        logisticsUsd: privateClientOrders.logisticsUsd,
        usdToAedRate: privateClientOrders.usdToAedRate,
      })
      .from(privateClientOrders)
      .where(eq(privateClientOrders.id, orderId))
      .limit(1);

    const accepted = request.totalCostUsd;
    if (!chain || accepted === null || accepted === undefined) return;

    /* 3. Held to the accepted total */
    const settled = reconcileReleaseTotal({
      chainTotalUsd: chain.totalUsd,
      chainLogisticsUsd: chain.logisticsUsd,
      acceptedTotalUsd: accepted,
    });

    if (settled.differenceUsd !== 0) {
      const rate = chain.usdToAedRate ?? DEFAULT_EXCHANGE_RATES.usdToAed;

      await db
        .update(privateClientOrders)
        .set({
          totalUsd: settled.totalUsd,
          totalAed: round2(settled.totalUsd * rate),
          logisticsUsd: settled.logisticsUsd,
          updatedAt: new Date(),
        })
        .where(eq(privateClientOrders.id, orderId));
    }

    const versionChanged =
      !!card && !!request.clearanceRateVersion && card.version !== request.clearanceRateVersion;

    await db.insert(privateClientOrderActivityLogs).values({
      orderId,
      userId: confirmedBy,
      action: 'release_total_reconciled',
      notes: [
        `Held to the accepted total $${settled.totalUsd.toFixed(2)}`,
        settled.differenceUsd !== 0
          ? `(rate card chain $${round2(chain.totalUsd).toFixed(2)}; ${settled.differenceUsd > 0 ? '+' : ''}$${settled.differenceUsd.toFixed(2)} for charges outside it: drive, repack, additional charge or figures set on the quote)`
          : '(equal to the rate card chain)',
        versionChanged
          ? `Quoted on rate card ${request.clearanceRateVersion}, accepted on ${card?.version}.`
          : null,
        unvaluedLines.length
          ? `No wine value found for: ${unvaluedLines.join('; ')}. The sales order will ask for a price.`
          : null,
      ]
        .filter(Boolean)
        .join(' '),
      metadata: {
        acceptedTotalUsd: settled.totalUsd,
        chainTotalUsd: round2(chain.totalUsd),
        differenceUsd: settled.differenceUsd,
        chainLogisticsUsd: round2(chain.logisticsUsd),
        logisticsUsd: settled.logisticsUsd,
        deliveryCostUsd: request.deliveryCostUsd,
        clearanceCostUsd: request.clearanceCostUsd,
        serviceFeeUsd: request.serviceFeeUsd,
        repackCostUsd: request.repackCostUsd,
        additionalChargeUsd: request.additionalChargeUsd,
        additionalChargeLabel: request.additionalChargeLabel,
        quotedRateVersion: request.clearanceRateVersion,
        acceptedRateVersion: card?.version ?? null,
        unvaluedLines,
      },
    });
  } catch (error) {
    logger.error('[cellar] Release order raised but not priced as accepted', {
      orderId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};

export default settleReleaseOrderPricing;
