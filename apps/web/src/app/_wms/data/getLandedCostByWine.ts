import { and, eq, inArray, sql } from 'drizzle-orm';

import db from '@/database/client';
import {
  wmsOwnerPricingSettings,
  wmsProductPricing,
  wmsStock,
} from '@/database/schema';

import PRICE_LIST_RATES from '../constants/priceListRates';
import lotShipmentCost from '../utils/lotShipmentCost';
import lwinPakKey, { lwinPakKeyOf } from '../utils/lwinPakKey';
import ownerPricingJoin from '../utils/ownerPricingJoin';
import ownerPricingReady from '../utils/ownerPricingReady';
import pricePricingManagerRow from '../utils/pricePricingManagerRow';
import stockPricingInput from '../utils/stockPricingInput';
import stockPricingSelect from '../utils/stockPricingSelect';

export interface WineLandedCost {
  /** Landed cost per bottle, USD: import + logistics + transfer + override */
  landedPerBottle: number;
  /** Bottles on the shelf across the holders the cost was taken from */
  bottlesHeld: number;
}

/**
 * Landed cost per bottle for each wine, from the Pricing Manager's own select
 * and price function
 *
 * Keyed pack-agnostically (`lwinPakKeyOf`), because a cost is per bottle and a
 * 3-pack repack or an invoice line sold under a different pack is the same
 * wine. Where several owners hold a wine, the highest landed cost among those
 * with stock on the shelf is taken — the same floor the price lists keep — and
 * a wine with none on the shelf falls back to the highest across every lot,
 * so a sold-out wine still has a cost.
 *
 * Staff only: never put these figures on a client, member or partner feed.
 *
 * @example
 *   const costs = await getLandedCostByWine(['1012781-2012-06-00750']);
 *   costs.get(lwinPakKeyOf('1012781-2012-06-00750'))?.landedPerBottle; // 312.5
 *
 * @param lwin18s - Dashed LWIN18s to look up; omit for every wine in stock
 * @returns Landed cost per wine, by pack-agnostic key; wines with no cost are left out
 */
const getLandedCostByWine = async (lwin18s?: string[]) => {
  const result = new Map<string, WineLandedCost>();
  const keys = lwin18s ? [...new Set(lwin18s.filter(Boolean).map(lwinPakKeyOf))] : null;

  if (keys && keys.length === 0) return result;

  const rows = await db
    .select({
      key: sql<string>`${lwinPakKey(wmsStock.lwin18)}`,
      ownerId: wmsStock.ownerId,
      ...stockPricingSelect,
      bottles: sql<number>`SUM(${wmsStock.availableCases} * GREATEST(COALESCE(${wmsStock.caseConfig}, 1), 1))::int`,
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
    .where(keys ? and(inArray(lwinPakKey(wmsStock.lwin18), keys)) : undefined)
    .groupBy(lwinPakKey(wmsStock.lwin18), wmsStock.ownerId);

  const onShelf = new Map<string, WineLandedCost>();
  const anyLot = new Map<string, WineLandedCost>();

  for (const raw of rows) {
    const landed = pricePricingManagerRow(stockPricingInput(raw), PRICE_LIST_RATES).landed;
    if (landed == null || !(landed > 0)) continue;

    const bottles = Math.max(0, Number(raw.bottles) || 0);
    const keep = (target: Map<string, WineLandedCost>) => {
      const seen = target.get(raw.key);
      target.set(raw.key, {
        landedPerBottle: Math.max(seen?.landedPerBottle ?? 0, landed),
        bottlesHeld: (seen?.bottlesHeld ?? 0) + bottles,
      });
    };

    keep(anyLot);
    if (bottles > 0) keep(onShelf);
  }

  for (const [key, cost] of anyLot) {
    const held = onShelf.get(key);
    result.set(key, {
      landedPerBottle: Math.round((held ?? cost).landedPerBottle * 100) / 100,
      bottlesHeld: held?.bottlesHeld ?? 0,
    });
  }

  return result;
};

export default getLandedCostByWine;
