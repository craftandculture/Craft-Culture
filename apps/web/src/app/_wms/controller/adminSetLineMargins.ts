import { eq } from 'drizzle-orm';
import { z } from 'zod';

import db from '@/database/client';
import { wmsOwnerProductPricing } from '@/database/schema';
import { adminProcedure } from '@/lib/trpc/procedures';

import ownerPricingReady from '../utils/ownerPricingReady';
import pakKeyOf from '../utils/pakKeyOf';
import writeProductPricing from '../utils/writeProductPricing';

/**
 * Set the margin on one wine or on many at once.
 *
 * Stores a MARGIN rather than a price, so the figure keeps working when the
 * cost moves — a bulk-applied price silently goes stale the moment freight is
 * allocated, which is how wine ends up selling on last month's cost.
 *
 * Passing null for a book clears that override, handing the wine back to the
 * tiers. One line and a whole shipment go through the same path: apply a flat
 * percentage across the lines on screen, then override the few that need it.
 *
 * @example
 *   await trpcClient.wms.admin.stock.pricing.setLineMargins.mutate({
 *     lwin18s: ['1014525-2019-06-00750'], b2bMarginPct: 20, pcMarginPct: 30,
 *   });
 */
const adminSetLineMargins = adminProcedure
  .input(
    z.object({
      lwin18s: z.array(z.string()).min(1).max(500),
      /** The holding these rows are; a wine several own is priced per owner */
      ownerId: z.string().uuid().nullish(),
      /** Null clears the override for that book. */
      b2bMarginPct: z.number().min(0).lt(100).nullable().optional(),
      pcMarginPct: z.number().min(0).lt(100).nullable().optional(),
    }),
  )
  .mutation(async ({ input, ctx }) => {
    const { lwin18s, b2bMarginPct, pcMarginPct, ownerId } = input;

    if (b2bMarginPct === undefined && pcMarginPct === undefined) {
      return { updated: 0, splitWines: 0, ownerRows: 0 };
    }

    /*
      Applied to the rows the price screens read.

      This keyed on the exact LWIN18, while every read joins pricing
      pack-agnostically — so a margin set from a 2-pack line landed on a new
      row while the 6-pack row the screen was reading kept the old figure.

      A wine split between owners is read from each owner's own row, never the
      shared one. With no owner given (the selection bar), the margin went to
      the shared row alone, so it changed nothing on those wines while the
      screen said it had. It now goes to every owner's row as well, and the
      reply says how many wines and owner rows it actually reached.
    */
    const ownerRowsReady = !ownerId && (await ownerPricingReady());
    const set = {
      ...(b2bMarginPct !== undefined ? { b2bMarginPct: b2bMarginPct ?? null } : {}),
      ...(pcMarginPct !== undefined ? { pcMarginPct: pcMarginPct ?? null } : {}),
    };

    const results = await Promise.all(
      lwin18s.map(async (lwin18) => {
        const forkedOwners = ownerRowsReady
          ? await db
              .select({ ownerId: wmsOwnerProductPricing.ownerId })
              .from(wmsOwnerProductPricing)
              .where(eq(wmsOwnerProductPricing.pakKey, pakKeyOf(lwin18)))
          : [];

        if (forkedOwners.length === 0) {
          await writeProductPricing({ lwin18, ownerId, set, userId: ctx.user.id });
          return { ownerRows: 0 };
        }

        // The shared row too, so a holder who later forks starts from it
        await writeProductPricing({ lwin18, set, userId: ctx.user.id });
        for (const owner of forkedOwners) {
          await writeProductPricing({
            lwin18,
            ownerId: owner.ownerId,
            set,
            userId: ctx.user.id,
          });
        }
        return { ownerRows: forkedOwners.length };
      }),
    );

    const ownerRows = results.reduce((sum, r) => sum + r.ownerRows, 0);
    const splitWines = results.filter((r) => r.ownerRows > 0).length;

    return {
      updated: lwin18s.length,
      /** Wines split between owners, set on each owner's own row */
      splitWines,
      ownerRows,
      b2bMarginPct,
      pcMarginPct,
    };
  });

export default adminSetLineMargins;
