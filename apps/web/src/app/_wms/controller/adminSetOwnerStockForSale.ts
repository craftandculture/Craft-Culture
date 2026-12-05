import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';

import db from '@/database/client';
import { wmsStock } from '@/database/schema';
import { staffAdminProcedure } from '@/lib/trpc/procedures';

/**
 * Hold one owner's stock off the price lists, or put it back on sale
 *
 * The price lists offer every row in our warehouse that is not marked
 * not-for-sale, whoever owns it, so a member's wine that arrived without the
 * hold was listed to trade as if it were ours (Martin Cubasch and Raju Shroff,
 * Dec 2026). Pricing Manager's Hold back does not help: it is per wine across
 * every owner, and the catalogue does not read it.
 *
 * Scoped to one owner, optionally to some of their wines, so nobody else's
 * stock of the same wine is touched.
 *
 * @example
 *   await trpcClient.wms.admin.stock.pricing.setOwnerStockForSale.mutate({
 *     ownerId: 'uuid',
 *     notForSale: true,
 *   });
 */
const adminSetOwnerStockForSale = staffAdminProcedure
  .input(
    z.object({
      ownerId: z.string().uuid(),
      /** Only these wines; every row the owner holds when left out */
      lwin18s: z.array(z.string().min(1)).min(1).max(500).optional(),
      /** true = held for the owner, false = for sale */
      notForSale: z.boolean(),
    }),
  )
  .mutation(async ({ input }) => {
    const { ownerId, lwin18s, notForSale } = input;

    const rows = await db
      .update(wmsStock)
      .set({ notForSale, updatedAt: new Date() })
      .where(
        and(
          eq(wmsStock.ownerId, ownerId),
          ...(lwin18s ? [inArray(wmsStock.lwin18, lwin18s)] : []),
        ),
      )
      .returning({
        id: wmsStock.id,
        lwin18: wmsStock.lwin18,
        productName: wmsStock.productName,
        ownerName: wmsStock.ownerName,
        quantityCases: wmsStock.quantityCases,
      });

    return { notForSale, updated: rows.length, rows };
  });

export default adminSetOwnerStockForSale;
