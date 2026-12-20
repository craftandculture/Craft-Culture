import { adminProcedure } from '@/lib/trpc/procedures';

import { setSellingPriceSchema } from '../schemas/pricingManagerSchema';
import writeSellingPrice from '../utils/writeSellingPrice';

/**
 * Save a wine's PC selling price for one holding
 *
 * Written to the holding owner's pricing row, which the price lists read (see
 * writeSellingPrice). Creates the wine's pricing row if it has none.
 *
 * @param lwin18 - The product LWIN18 identifier
 * @param ownerId - The holding's owner, where known
 * @param sellingPricePerBottle - Selling price per bottle in USD
 */
const adminSetSellingPrice = adminProcedure
  .input(setSellingPriceSchema)
  .mutation(async ({ input, ctx }) => {
    const { lwin18, sellingPricePerBottle, ownerId } = input;

    const written = await writeSellingPrice({
      lwin18,
      ownerId,
      price: sellingPricePerBottle,
      userId: ctx.user.id,
    });

    return { lwin18, sellingPricePerBottle, ownerOnly: written.ownerOnly };
  });

export default adminSetSellingPrice;
