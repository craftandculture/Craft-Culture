import { TRPCError } from '@trpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';

import db from '@/database/client';
import { products, wmsStock } from '@/database/schema';
import { staffAdminProcedure } from '@/lib/trpc/procedures';

/**
 * Correct where a wine is from, or which list it belongs on, for one stock line
 *
 * The price lists read region and country from the product record first and
 * fall back to the wine register by LWIN; a line held under the wrong LWIN
 * borrows the wrong place (Racines Sparkling read as Shanxi, China). Setting
 * the place on the product record fixes the lists without recoding stock.
 * Category moves a line between the wine and spirits lists (a rum filed as
 * Wine showed on the wine list).
 *
 * @example
 *   wms.admin.stock.setWineDetails({ lwin18: '2150228-1000-06-00750', region: 'California', country: 'United States' });
 */
const adminSetWineDetails = staffAdminProcedure
  .input(
    z
      .object({
        lwin18: z.string().min(1),
        region: z.string().trim().min(1).max(80).optional(),
        country: z.string().trim().min(1).max(80).optional(),
        category: z.enum(['Wine', 'Spirits', 'RTD']).optional(),
      })
      .refine((v) => v.region || v.country || v.category, {
        message: 'Nothing to change',
      }),
  )
  .mutation(async ({ input }) => {
    const { lwin18, region, country, category } = input;

    const [line] = await db
      .select({ productName: wmsStock.productName, producer: wmsStock.producer })
      .from(wmsStock)
      .where(eq(wmsStock.lwin18, lwin18))
      .limit(1);

    if (!line) {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'No stock is held under that LWIN' });
    }

    if (category) {
      await db.update(wmsStock).set({ category }).where(eq(wmsStock.lwin18, lwin18));
    }

    if (region || country) {
      await db
        .insert(products)
        .values({
          lwin18,
          name: line.productName,
          producer: line.producer,
          region: region ?? null,
          country: country ?? null,
        })
        .onConflictDoUpdate({
          target: products.lwin18,
          set: {
            ...(region ? { region } : {}),
            ...(country ? { country } : {}),
          },
        });
    }

    return { lwin18, region: region ?? null, country: country ?? null, category: category ?? null };
  });

export default adminSetWineDetails;
