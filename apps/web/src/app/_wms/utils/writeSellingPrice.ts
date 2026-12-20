import { client } from '@/database/client';

import pakKeyOf from './pakKeyOf';
import writeProductPricing from './writeProductPricing';

/**
 * Save a wine's PC (private-client) price for one holding, where the price
 * lists will read it
 *
 * A PC price typed with an owner selected went to `wms_owner_pricing`, which
 * the Pricing Manager's owner view read and nothing else did: the price list,
 * the All owners view and the export all priced the wine as if it had never
 * been typed. It is now saved on the owner's own pricing row (the row
 * `writeProductPricing` keeps per owner, which the price list reads), and any
 * old `wms_owner_pricing` value for the same wine and owner is brought into
 * line so the older figure cannot shadow the new one.
 *
 * @example
 *   await writeSellingPrice({ lwin18, ownerId, price: 210, userId });
 *
 * @param lwin18 - Any pack of the wine
 * @param ownerId - The holding's owner, where known
 * @param price - PC price per bottle, USD
 * @param userId - Who is saving it
 * @returns Whether the write was that owner's alone
 */
const writeSellingPrice = async ({
  lwin18,
  ownerId,
  price,
  userId,
}: {
  lwin18: string;
  ownerId?: string | null;
  price: number;
  userId: string;
}) => {
  const written = await writeProductPricing({
    lwin18,
    ownerId,
    set: { sellingPricePerBottle: price },
    userId,
  });

  if (ownerId) {
    const pakKey = pakKeyOf(lwin18);

    await client`
      UPDATE wms_owner_pricing
         SET pc_selling_price_per_bottle = ${price},
             updated_by = ${userId},
             updated_at = NOW()
       WHERE owner_id = ${ownerId}
         AND split_part(lwin18, '-', 1) || '-' || split_part(lwin18, '-', 2) || '-' || split_part(lwin18, '-', 4) = ${pakKey}
    `;
  }

  return written;
};

export default writeSellingPrice;
