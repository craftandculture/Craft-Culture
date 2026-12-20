import { and, eq, gt, isNull, or, sql } from 'drizzle-orm';

import db from '@/database/client';
import {
  wmsOwnerPricingSettings,
  wmsProductPricing,
  wmsStock,
} from '@/database/schema';

import { lotShipmentCostAs, pricingLotShipmentCost } from '../utils/lotShipmentCost';
import lwinPakKey from '../utils/lwinPakKey';
import ownerPricingJoin from '../utils/ownerPricingJoin';
import ownerPricingReady from '../utils/ownerPricingReady';
import stockLotCosts from '../utils/stockLotCosts';
import type { StockLotRaw } from '../utils/stockLotCosts';
import stockPricingInput from '../utils/stockPricingInput';
import stockPricingSelect from '../utils/stockPricingSelect';

/**
 * Every wine on hand, one row per wine and owner, priced as the Pricing
 * Manager prices it and costed lot by lot
 *
 * The Pricing Manager tiles and the Stock Explorer valuation both read this.
 * Stock Explorer had its own model: the shipment's landed cost PLUS the
 * owner's $25 logistics (freight counted twice), a 0% In Bond default where
 * the price list uses 10%, and the latest line for the wine whoever's it was.
 *
 * Each row is ready for `pricePricingManagerRow` (its price, from the pricing
 * lot) and carries `lots` (each stock row's own cost) for what it is worth at
 * cost.
 *
 * @example
 *   const rows = await getStockValuationRows({ ownerId });
 *
 * @param filters - Optional owner and category
 * @returns One row per wine and owner with stock on hand
 */
const getStockValuationRows = async (
  filters: { ownerId?: string | null; category?: string | null } = {},
) => {
  const where = [gt(wmsStock.quantityCases, 0)];

  if (filters.ownerId) where.push(eq(wmsStock.ownerId, filters.ownerId));
  if (filters.category === 'Wine') {
    where.push(or(eq(wmsStock.category, 'Wine'), isNull(wmsStock.category))!);
  } else if (filters.category) {
    where.push(eq(wmsStock.category, filters.category));
  }

  // Loose bottles from cracked cases count too — see wms/WMS.md
  const bottles = sql`(${wmsStock.quantityCases} * COALESCE(${wmsStock.caseConfig}, 1) + COALESCE(${wmsStock.openBottles}, 0))`;

  const rows = await db
    .select({
      lwin18: wmsStock.lwin18,
      ownerId: wmsStock.ownerId,
      ownerName: sql<string | null>`MAX(${wmsStock.ownerName})`,
      ...stockPricingSelect,
      /*
        Each stock row once, however many pricing rows the pack-agnostic join
        matched (DISTINCT on the row's id inside the object).
      */
      lots: sql<StockLotRaw[] | null>`JSONB_AGG(DISTINCT JSONB_BUILD_OBJECT(
        'stockId', ${wmsStock.id},
        'productCost', rowlot.product_cost,
        'landedCost', rowlot.landed_cost,
        'ownLine', rowlot.own_line,
        'bottles', ${bottles},
        'cases', ${wmsStock.quantityCases}
      ))`,
    })
    .from(wmsStock)
    .leftJoin(
      wmsProductPricing,
      sql`${lwinPakKey(wmsProductPricing.lwin18)} = ${lwinPakKey(wmsStock.lwin18)}`,
    )
    .leftJoin(ownerPricingJoin(await ownerPricingReady()), sql`true`)
    .leftJoin(
      wmsOwnerPricingSettings,
      eq(wmsOwnerPricingSettings.ownerId, wmsStock.ownerId),
    )
    .leftJoin(pricingLotShipmentCost, sql`true`)
    .leftJoin(lotShipmentCostAs('rowlot'), sql`true`)
    .where(and(...where))
    .groupBy(wmsStock.lwin18, wmsStock.ownerId);

  return rows.map((row) => {
    const input = stockPricingInput(row);

    return {
      ...input,
      /** Cases on hand, each stock row counted once */
      cases: (row.lots ?? []).reduce((sum, lot) => sum + (Number(lot.cases) || 0), 0),
      lots: stockLotCosts(row, row.lots),
    };
  });
};

export default getStockValuationRows;
