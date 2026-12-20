import { and, eq, gt, isNull, or, sql } from 'drizzle-orm';

import db from '@/database/client';
import {
  wmsOwnerPricingSettings,
  wmsProductPricing,
  wmsStock,
} from '@/database/schema';
import { adminProcedure } from '@/lib/trpc/procedures';

import { bulkApplyMarginSchema } from '../schemas/pricingManagerSchema';
import { pricingLotShipmentCost } from '../utils/lotShipmentCost';
import lwinPakKey from '../utils/lwinPakKey';
import ownerPricingJoin from '../utils/ownerPricingJoin';
import ownerPricingReady from '../utils/ownerPricingReady';
import pricePricingManagerRow, { isSpiritOrRtd } from '../utils/pricePricingManagerRow';
import recordPricingChanges from '../utils/recordPricingChanges';
import stockPricingInput from '../utils/stockPricingInput';
import stockPricingSelect from '../utils/stockPricingSelect';
import writeProductPricing from '../utils/writeProductPricing';

/** Wines priced at once; each wine's owners are written one after another */
const CONCURRENCY = 8;

/**
 * Bulk-apply a PC margin on top of each line's In Bond price
 *
 * Stores the MARGIN on each holding (`pcMarginPct`, as `setLineMargins`
 * does), not a dollar price. It stored the price it worked out that day, so
 * when freight was allocated or an invoice corrected the PC price stayed
 * where it was and drifted under the new In Bond price. A margin follows the
 * cost: PC = In Bond over (1 − margin), priced by `pricePricingManagerRow`
 * like every other price, so it can never fall below In Bond.
 *
 * Holdings are found and costed exactly as the Pricing Manager row is
 * (`stockPricingSelect` → `stockPricingInput`), and only holdings with a cost
 * are set. "Already priced" means a PC margin, a stored PC price or an old
 * per-owner PC price is there; those are left unless overwriting. Spirits and
 * RTD have one sell price (their In Bond), so no PC margin is stored on them.
 *
 * Every margin goes through `writeProductPricing` for that holding's owner, so
 * a wine split between owners is set on each owner's own row (the rows the
 * price lists read) and the per-wine history records it.
 *
 * @param marginPercent - The PC margin percentage (e.g. 20 for 20%)
 * @param category - Optional category filter (Wine, Spirits, RTD)
 * @param ownerId - Optional owner; only their holdings are priced
 * @param inbondMarginPct - The toolbar In Bond %, where neither the line nor the owner sets one
 * @param overwriteExisting - Whether to overwrite holdings that already have a PC price
 * @returns How many holdings were priced, left alone (already priced), or had no cost
 */
const adminBulkApplyMargin = adminProcedure
  .input(bulkApplyMarginSchema)
  .mutation(async ({ input, ctx }) => {
    const { marginPercent, category, ownerId, inbondMarginPct, overwriteExisting } =
      input;

    const categoryFilter =
      category === 'Wine'
        ? or(eq(wmsStock.category, 'Wine'), isNull(wmsStock.category))
        : category
          ? eq(wmsStock.category, category)
          : undefined;

    const groups = await db
      .select({
        lwin18: wmsStock.lwin18,
        ownerId: wmsStock.ownerId,
        pakKey: sql<string>`${lwinPakKey(wmsStock.lwin18)}`,
        ...stockPricingSelect,
      })
      .from(wmsStock)
      .leftJoin(
        wmsProductPricing,
        sql`${lwinPakKey(wmsProductPricing.lwin18)} = ${lwinPakKey(wmsStock.lwin18)}`,
      )
      .leftJoin(ownerPricingJoin(await ownerPricingReady()), sql`true`)
      .leftJoin(pricingLotShipmentCost, sql`true`)
      .leftJoin(
        wmsOwnerPricingSettings,
        eq(wmsOwnerPricingSettings.ownerId, wmsStock.ownerId),
      )
      .where(
        and(
          gt(wmsStock.quantityCases, 0),
          categoryFilter,
          ownerId ? eq(wmsStock.ownerId, ownerId) : undefined,
        ),
      )
      .groupBy(wmsStock.lwin18, wmsStock.ownerId);

    const rates = {
      ownerSelected: !!ownerId,
      effInbondPct: inbondMarginPct,
      effPcPct: null,
      inBondMarkupPct: inbondMarginPct,
      pcMarginPct: 0,
    };

    let updated = 0;
    let skipped = 0;
    let unpriced = 0;

    const byWine = new Map<string, typeof groups>();

    for (const group of groups) {
      const list = byWine.get(group.pakKey) ?? [];
      list.push(group);
      byWine.set(group.pakKey, list);
    }

    const priceWine = async (wineGroups: typeof groups) => {
      for (const group of wineGroups) {
        // One sell price, no PC on top: nothing to apply
        if (isSpiritOrRtd(group.category)) continue;

        const row = pricePricingManagerRow(stockPricingInput(group), rates);

        if (row.inBond == null || row.inBond <= 0) {
          unpriced += 1;
          continue;
        }

        const alreadyPriced =
          group.pcMarginPct != null ||
          (group.sellingPricePerBottle != null && Number(group.sellingPricePerBottle) > 0) ||
          (group.ownerPcPrice != null && Number(group.ownerPcPrice) > 0);

        if (!overwriteExisting && alreadyPriced) {
          skipped += 1;
          continue;
        }

        await writeProductPricing({
          lwin18: group.lwin18,
          ownerId: group.ownerId,
          set: { pcMarginPct: marginPercent },
          userId: ctx.user.id,
        });

        updated += 1;
      }
    };

    const wines = [...byWine.values()];

    for (let i = 0; i < wines.length; i += CONCURRENCY) {
      await Promise.all(wines.slice(i, i + CONCURRENCY).map(priceWine));
    }

    // A bulk run moves many prices at once; one line says what it did
    await recordPricingChanges([
      {
        scope: 'bulk',
        ownerId: ownerId ?? null,
        field: 'pcMarginPct',
        newValue: marginPercent,
        note: `Apply Margin ${marginPercent}% PC on In Bond, ${category ?? 'all categories'}: ${updated} PC margins set, ${skipped} already priced and left${overwriteExisting ? '' : ' (no overwrite)'}, ${unpriced} without a cost`,
        changedBy: ctx.user.id,
      },
    ]);

    return { updated, skipped, unpriced };
  });

export default adminBulkApplyMargin;
