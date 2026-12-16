import { and, eq, gt, isNull, or, sql } from 'drizzle-orm';

import db from '@/database/client';
import {
  wmsOwnerPricing,
  wmsOwnerPricingSettings,
  wmsProductPricing,
  wmsStock,
} from '@/database/schema';
import { adminProcedure } from '@/lib/trpc/procedures';

import { bulkApplyMarginSchema } from '../schemas/pricingManagerSchema';
import lotShipmentCost from '../utils/lotShipmentCost';
import lwinPakKey from '../utils/lwinPakKey';
import ownerPricingJoin from '../utils/ownerPricingJoin';
import ownerPricingReady from '../utils/ownerPricingReady';
import pricePricingManagerRow from '../utils/pricePricingManagerRow';
import recordPricingChanges from '../utils/recordPricingChanges';
import stockPricingInput from '../utils/stockPricingInput';
import stockPricingSelect from '../utils/stockPricingSelect';
import writeProductPricing from '../utils/writeProductPricing';

/** Wines priced at once; each wine's owners are written one after another */
const CONCURRENCY = 8;

/**
 * Bulk-apply a PC margin on top of each line's In Bond price
 *
 * Priced exactly as the Pricing Manager row is: the same inputs
 * (`stockPricingSelect` → `stockPricingInput`) and the same arithmetic
 * (`pricePricingManagerRow`), so landed cost is the lot's own invoice cost,
 * live freight and the transfer fee, and In Bond takes a margin typed on the
 * line before the owner's rate before the toolbar's. PC = In Bond over
 * (1 − margin), so it can never fall below In Bond.
 *
 * It used to build cost from the typed import price plus a flat logistics
 * figure, keyed on the exact LWIN18, and bypass the per-wine write: a wine
 * whose typed import was below its invoice got a PC price under its own In
 * Bond price.
 *
 * Every price goes through `writeProductPricing` for that holding's owner, so
 * a wine split between owners is set on each owner's own row (the rows the
 * price lists read) and the per-wine history records it. With an owner
 * selected, the owner's stored PC price on this screen is kept in step.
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

    const divisor = 1 - marginPercent / 100;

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
      .leftJoin(lotShipmentCost, sql`true`)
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

    /* The owner's stored PC prices, which this screen shows with an owner selected */
    const storedOwnerPrices = ownerId
      ? new Map(
          (
            await db
              .select({
                lwin18: wmsOwnerPricing.lwin18,
                price: wmsOwnerPricing.pcSellingPricePerBottle,
              })
              .from(wmsOwnerPricing)
              .where(eq(wmsOwnerPricing.ownerId, ownerId))
          ).map((row) => [row.lwin18, row.price]),
        )
      : new Map<string, number>();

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
        const row = pricePricingManagerRow(stockPricingInput(group), {
          ...rates,
          ownerPcPrice: storedOwnerPrices.get(group.lwin18) ?? null,
        });

        if (row.inBond == null || row.inBond <= 0) {
          unpriced += 1;
          continue;
        }

        const existing = ownerId
          ? (storedOwnerPrices.get(group.lwin18) ?? group.sellingPricePerBottle)
          : group.sellingPricePerBottle;

        if (!overwriteExisting && existing != null && Number(existing) > 0) {
          skipped += 1;
          continue;
        }

        const sell =
          Math.round(((Math.round(row.inBond * 100) / 100) / divisor) * 100) / 100;

        await writeProductPricing({
          lwin18: group.lwin18,
          ownerId: group.ownerId,
          set: { sellingPricePerBottle: sell },
          userId: ctx.user.id,
        });

        if (ownerId) {
          await db
            .insert(wmsOwnerPricing)
            .values({
              lwin18: group.lwin18,
              ownerId,
              pcSellingPricePerBottle: sell,
              updatedBy: ctx.user.id,
            })
            .onConflictDoUpdate({
              target: [wmsOwnerPricing.lwin18, wmsOwnerPricing.ownerId],
              set: {
                pcSellingPricePerBottle: sell,
                updatedBy: ctx.user.id,
                updatedAt: new Date(),
              },
            });
        }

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
        field: 'sellingPricePerBottle',
        newValue: marginPercent,
        note: `Apply Margin ${marginPercent}% PC on In Bond, ${category ?? 'all categories'}: ${updated} prices set, ${skipped} already priced and left${overwriteExisting ? '' : ' (no overwrite)'}, ${unpriced} without a cost`,
        changedBy: ctx.user.id,
      },
    ]);

    return { updated, skipped, unpriced };
  });

export default adminBulkApplyMargin;
