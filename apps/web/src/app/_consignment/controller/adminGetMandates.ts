import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';

import { COMMISSION_RATES } from '@/app/_consignment/constants/commissionRates';
import db from '@/database/client';
import { saleMandateLots, saleMandates } from '@/database/schema';
import { staffAdminProcedure } from '@/lib/trpc/procedures';

import getMandateListPrices from '../data/getMandateListPrices';
import isAgreedOffPortal from '../utils/isAgreedOffPortal';
import notAgreedOffPortal from '../utils/notAgreedOffPortal';

/**
 * Offers across every member
 *
 * Drafts are excluded unless asked for: a member part-way through pricing
 * something has not asked us for anything, and a queue that shows unfinished
 * work trains people to ignore it.
 *
 * Prices agreed with a member away from the portal are open offers too, so
 * their bottles are accounted for, but they are not awaiting review: they
 * carry `agreedOffPortal` and are left out of the Awaiting review filter.
 */
const adminGetMandates = staffAdminProcedure
  .input(
    z
      .object({
        status: z
          .enum(['open', 'all', 'offered', 'listed', 'placed', 'sold'])
          .default('open'),
      })
      .optional(),
  )
  .query(async ({ input }) => {
    const status = input?.status ?? 'open';

    const mandates = await db
      .select()
      .from(saleMandates)
      .where(
        status === 'all'
          ? undefined
          : status === 'open'
            ? inArray(saleMandates.status, [
                'offered',
                'listed',
                'placed',
                'partially_sold',
              ])
            : status === 'offered'
              ? // Awaiting review is a decision list: agreed prices have nothing to decide
                and(eq(saleMandates.status, 'offered'), notAgreedOffPortal)
              : eq(saleMandates.status, status),
      )
      .orderBy(desc(saleMandates.offeredAt))
      .limit(200);

    if (mandates.length === 0) return { mandates: [] };

    const lots = await db
      .select()
      .from(saleMandateLots)
      .where(
        inArray(
          saleMandateLots.mandateId,
          mandates.map((mandate) => mandate.id),
        ),
      );

    const byMandate = new Map<string, typeof lots>();

    for (const lot of lots) {
      byMandate.set(lot.mandateId, [
        ...(byMandate.get(lot.mandateId) ?? []),
        lot,
      ]);
    }

    const listPrices = await getMandateListPrices([
      ...new Set(lots.map((lot) => lot.stockId)),
    ]);
    const floorRate = Math.max(COMMISSION_RATES.trade, COMMISSION_RATES.collector) / 100;

    return {
      mandates: mandates.map((mandate) => ({
        ...mandate,
        /** Recorded from a price agreed away from the portal: listed only on purpose */
        agreedOffPortal: isAgreedOffPortal(mandate.adminNotes),
        lots: byMandate.get(mandate.id) ?? [],
        /*
          What a buyer pays on the trade list: the Pricing Manager's in-bond
          price, with the ask grossed up at the higher commission as a floor
          only, exactly as priceListPrice lists it. Null when unpriced.
        */
        listPerBottleUsd: (() => {
          const pm = Math.max(
            0,
            ...(byMandate.get(mandate.id) ?? []).map(
              (lot) => listPrices.get(lot.stockId) ?? 0,
            ),
          );
          const floor = mandate.askPerBottleUsd / (1 - floorRate);

          return pm > 0 ? Math.round(Math.max(pm, floor) * 100) / 100 : null;
        })(),
        listFromPricingManager: (byMandate.get(mandate.id) ?? []).some(
          (lot) =>
            (listPrices.get(lot.stockId) ?? 0) >=
            mandate.askPerBottleUsd / (1 - floorRate),
        ),
      })),
    };
  });

export default adminGetMandates;
