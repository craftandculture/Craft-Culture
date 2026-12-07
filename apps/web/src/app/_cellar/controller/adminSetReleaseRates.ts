import { eq, isNull } from 'drizzle-orm';
import { z } from 'zod';

import db from '@/database/client';
import { cellarReleaseRates } from '@/database/schema';
import { staffAdminProcedure } from '@/lib/trpc/procedures';

/**
 * Set the rate card a member's releases are priced from
 *
 * Passing no partner sets the house default, which every member without a card
 * of their own falls back to.
 */
const adminSetReleaseRates = staffAdminProcedure
  .input(
    z.object({
      partnerId: z.string().uuid().nullable(),
      version: z.string().min(1).max(60).default('v1'),
      dutyPct: z.number().min(0).max(200).default(0),
      vatPct: z.number().min(0).max(100).default(0),
      distributorMarginPct: z.number().min(0).max(200).default(0),
      /** A fixed distributor charge per bottle, in USD, beside the percentage */
      distributorPerBottle: z.number().min(0).max(10_000).default(0),
      /**
       * The Bottle Store's logistics per bottle, in AED. Set, it replaces the
       * delivery call-out and per-case charge; zero for other distributors
       */
      distributorLogisticsAed: z.number().min(0).max(10_000).default(5),
      ccMarginPct: z.number().min(0).max(200).default(0),
      transferPerBottle: z.number().min(0).default(0),
      /** Charged once per sealed case that has to be broken */
      repackPerCase: z.number().min(0).default(0),
      deliveryFlat: z.number().min(0).default(0),
      deliveryPerCase: z.number().min(0).default(0),
      /** Membership: the monthly fee, cases it includes, and each case above */
      membershipFeeAed: z.number().min(0).max(100_000).optional(),
      includedCases: z.number().int().min(0).max(10_000).optional(),
      extraCaseMonthlyAed: z.number().min(0).max(10_000).optional(),
      notes: z.string().max(500).optional(),
    }),
  )
  .mutation(async ({ ctx, input }) => {
    const { partnerId, ...rates } = input;

    const [existing] = await db
      .select({ id: cellarReleaseRates.id })
      .from(cellarReleaseRates)
      .where(
        partnerId
          ? eq(cellarReleaseRates.partnerId, partnerId)
          : isNull(cellarReleaseRates.partnerId),
      )
      .limit(1);

    if (existing) {
      await db
        .update(cellarReleaseRates)
        .set({ ...rates, updatedBy: ctx.user.id, updatedAt: new Date() })
        .where(eq(cellarReleaseRates.id, existing.id));

      return { updated: true };
    }

    await db
      .insert(cellarReleaseRates)
      .values({ partnerId, ...rates, updatedBy: ctx.user.id });

    return { updated: false };
  });

export default adminSetReleaseRates;
