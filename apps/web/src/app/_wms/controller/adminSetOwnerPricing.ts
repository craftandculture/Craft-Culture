import { adminProcedure } from '@/lib/trpc/procedures';

import { setOwnerPricingSchema } from '../schemas/pricingManagerSchema';
import writeSellingPrice from '../utils/writeSellingPrice';

/**
 * Save one owner's PC selling price for a wine
 *
 * Kept for older callers. It wrote only `wms_owner_pricing`, which the price
 * lists never read, so a price typed with an owner selected never published.
 * It now saves exactly as `setSellingPrice` does (writeSellingPrice): on the
 * owner's own pricing row, with any old per-owner figure kept in step.
 *
 * @param lwin18 - The product LWIN18 identifier
 * @param ownerId - The partner/owner UUID
 * @param pcSellingPricePerBottle - PC selling price per bottle in USD
 */
const adminSetOwnerPricing = adminProcedure
  .input(setOwnerPricingSchema)
  .mutation(async ({ input, ctx }) => {
    const { lwin18, ownerId, pcSellingPricePerBottle } = input;

    await writeSellingPrice({
      lwin18,
      ownerId,
      price: pcSellingPricePerBottle,
      userId: ctx.user.id,
    });

    return { lwin18, ownerId, pcSellingPricePerBottle };
  });

export default adminSetOwnerPricing;
