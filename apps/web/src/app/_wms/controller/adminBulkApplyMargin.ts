import { client } from '@/database/client';
import { adminProcedure } from '@/lib/trpc/procedures';

import { bulkApplyMarginSchema } from '../schemas/pricingManagerSchema';
import recordPricingChanges from '../utils/recordPricingChanges';

/**
 * Bulk-apply a margin percentage to products, calculating the selling price from
 * the landed cost (import price + flat logistics per bottle).
 *
 * Formula: sellingPrice = (importPrice + logistics) / (1 - marginPercent / 100)
 *
 * When `ownerId` is provided the result is written as a per-owner PC price in
 * `wms_owner_pricing` (e.g. Crurated at 3%, Cru Wine at a higher margin);
 * otherwise it updates the default selling price in `wms_product_pricing`.
 *
 * @param marginPercent - The target margin percentage (e.g., 20 for 20%)
 * @param category - Optional category filter (Wine, Spirits, RTD)
 * @param ownerId - Optional owner; writes owner-specific PC prices when set
 * @param logisticsPerBottle - Flat logistics cost added to import before margin
 * @param overwriteExisting - Whether to overwrite products that already have a price
 */
const adminBulkApplyMargin = adminProcedure
  .input(bulkApplyMarginSchema)
  .mutation(async ({ input, ctx }) => {
    const { marginPercent, category, ownerId, logisticsPerBottle, inbondMarginPct, overwriteExisting } =
      input;

    const divisor = 1 - marginPercent / 100;
    // PC is a margin on the in-bond (B2B) price: in-bond = landed / (1 - inbond%)
    const inbondDivisor = inbondMarginPct > 0 ? 1 - inbondMarginPct / 100 : 1;
    const logistics = logisticsPerBottle;

    // These arithmetic inputs are validated numbers (Zod), so they cannot carry
    // SQL — safe to inline. All string values (category, ownerId, user.id) are
    // passed as BOUND PARAMETERS below so safety does not rely on the schema.
    const landedExpr = `ROUND((p.import_price_per_bottle + COALESCE(p.cost_override_per_bottle, 0) + ${logistics})::numeric, 2)`;
    const inBondExpr = `ROUND((${landedExpr} / ${inbondDivisor})::numeric, 2)`;
    const sellExpr = `ROUND((${inBondExpr} / ${divisor})::numeric, 2)`;

    // Build the in-scope-LWIN subquery with $N placeholders starting at
    // `startIdx`; returns the SQL text + the params it consumes, in order.
    const buildStockScope = (startIdx: number) => {
      const params: string[] = [];
      let categoryFilter = '';
      if (category === 'Wine') {
        // fixed literal, no user input
        categoryFilter = `AND (category = 'Wine' OR category IS NULL)`;
      } else if (category) {
        params.push(category);
        categoryFilter = `AND category = $${startIdx + params.length - 1}`;
      }
      let ownerFilter = '';
      if (ownerId) {
        params.push(ownerId);
        ownerFilter = `AND owner_id = $${startIdx + params.length - 1}`;
      }
      const sql = `SELECT DISTINCT lwin18 FROM wms_stock WHERE quantity_cases > 0 ${categoryFilter} ${ownerFilter}`;
      return { sql, params };
    };

    const countScope = buildStockScope(1);
    const totalEligibleRows = await client.unsafe(
      `SELECT COUNT(*) as count FROM wms_product_pricing p
       WHERE p.import_price_per_bottle > 0 AND p.lwin18 IN (${countScope.sql})`,
      countScope.params,
    );
    const total = parseInt(totalEligibleRows[0]?.count ?? '0', 10);

    let updated: number;

    if (ownerId) {
      // Per-owner PC pricing → upsert into wms_owner_pricing.
      // Params in text order: $1 ownerId, $2 user.id, then scope from $3.
      const conflict = overwriteExisting
        ? `ON CONFLICT (lwin18, owner_id) DO UPDATE SET
             pc_selling_price_per_bottle = EXCLUDED.pc_selling_price_per_bottle,
             updated_by = EXCLUDED.updated_by,
             updated_at = NOW()`
        : `ON CONFLICT (lwin18, owner_id) DO NOTHING`;

      const scope = buildStockScope(3);
      const result = await client.unsafe(
        `INSERT INTO wms_owner_pricing (lwin18, owner_id, pc_selling_price_per_bottle, updated_by)
         SELECT p.lwin18, $1, ${sellExpr}, $2
         FROM wms_product_pricing p
         WHERE p.import_price_per_bottle > 0
           AND p.lwin18 IN (${scope.sql})
         ${conflict}`,
        [ownerId, ctx.user.id, ...scope.params],
      );
      updated = result.count;
    } else {
      // Default PC price → wms_product_pricing.selling_price_per_bottle.
      // Params in text order: $1 user.id, then scope from $2.
      const overwriteCondition = overwriteExisting
        ? ''
        : 'AND (p.selling_price_per_bottle IS NULL OR p.selling_price_per_bottle = 0)';

      const scope = buildStockScope(2);
      const result = await client.unsafe(
        `UPDATE wms_product_pricing p
         SET
           selling_price_per_bottle = ${sellExpr},
           updated_by = $1,
           updated_at = NOW()
         WHERE p.import_price_per_bottle > 0
           AND p.lwin18 IN (${scope.sql})
           ${overwriteCondition}`,
        [ctx.user.id, ...scope.params],
      );
      updated = result.count;
    }

    // A bulk run moves many prices at once; one line says what it did
    await recordPricingChanges([
      {
        scope: 'bulk',
        ownerId: ownerId ?? null,
        field: ownerId ? 'ownerPcPrice' : 'sellingPricePerBottle',
        newValue: marginPercent,
        note: `Apply Margin ${marginPercent}% on ${category ?? 'all categories'}: ${updated} prices set${overwriteExisting ? ', existing overwritten' : ''} (in-bond ${inbondMarginPct}%, logistics ${logisticsPerBottle} USD/btl)`,
        changedBy: ctx.user.id,
      },
    ]);

    return { updated, skipped: Math.max(0, total - updated) };
  });

export default adminBulkApplyMargin;
