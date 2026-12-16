import { and, eq, gt, like, sql } from 'drizzle-orm';

import { wmsLocations, wmsStock, wmsStockReservations } from '@/database/schema';

import lwinPackAgnosticPattern from './lwinPackAgnosticPattern';
import normalizeLwin18 from './normalizeLwin18';

interface PlanHeldPicksParams {
  /** The order the cases are held for */
  orderId: string;
  /** The ordered line's code (dashed or raw) */
  lwin18: string;
  /** Whole cases the line still needs */
  casesNeeded: number;
  /** Bottles per case ordered; only bays holding this pack qualify */
  orderedPack: number;
  /**
   * Held cases already given to earlier lines of the same build, by stock row.
   * Updated in place when a plan is returned.
   */
  used: Map<string, number>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any;
}

/**
 * Split a whole-case line across the bays its order already holds.
 *
 * A pick line names one bay, so a line held in two places sent the picker to
 * the one bay with enough free on its own. On SO-00323 ten cases of Di Meo
 * Greco di Tufo 2008 were held 4 at A-02-00 and 6 at A-04-03; the lower bay
 * read as empty (its four were this order's own) and the picker was sent up
 * to A-04-03 for all ten.
 *
 * Returns one entry per held bay, shelf before pallet and lowest level first,
 * only when the holds sit in two or more bays AND cover the whole line.
 * Anything else returns null and the caller's usual single-bay logic runs
 * unchanged.
 *
 * @example
 *   const plan = await planHeldPicks({ orderId, lwin18, casesNeeded: 10, orderedPack: 6, used, db });
 *   // [{ locationCode: 'A-02-00', cases: 4, ... }, { locationCode: 'A-04-03', cases: 6, ... }]
 *
 * @returns The bays and cases to pick, or null
 */
const planHeldPicks = async ({
  orderId,
  lwin18,
  casesNeeded,
  orderedPack,
  used,
  db,
}: PlanHeldPicksParams) => {
  if (casesNeeded <= 0 || orderedPack <= 0) return null;
  const pattern = lwinPackAgnosticPattern(normalizeLwin18(lwin18.trim()));
  if (!pattern) return null;

  const rows: {
    stockId: string;
    locationId: string;
    locationCode: string;
    lwin18: string;
    caseConfig: number | null;
    physicalCases: number;
    heldCases: number;
    level: string;
    onPallet: boolean;
  }[] = await db
    .select({
      stockId: wmsStock.id,
      locationId: wmsStock.locationId,
      locationCode: wmsLocations.locationCode,
      lwin18: wmsStock.lwin18,
      caseConfig: wmsStock.caseConfig,
      physicalCases: wmsStock.quantityCases,
      heldCases: sql<number>`COALESCE(SUM(${wmsStockReservations.quantityCases}), 0)::int`,
      level: wmsLocations.level,
      onPallet: sql<boolean>`COALESCE(${wmsLocations.storageMethod}::text = 'pallet', false)`,
    })
    .from(wmsStockReservations)
    .innerJoin(wmsStock, eq(wmsStock.id, wmsStockReservations.stockId))
    .innerJoin(wmsLocations, eq(wmsLocations.id, wmsStock.locationId))
    .where(
      and(
        eq(wmsStockReservations.orderId, orderId),
        eq(wmsStockReservations.status, 'active'),
        gt(wmsStockReservations.quantityCases, 0),
        like(wmsStock.lwin18, pattern),
        eq(wmsStock.caseConfig, orderedPack),
        gt(wmsStock.quantityCases, 0),
      ),
    )
    .groupBy(
      wmsStock.id,
      wmsStock.locationId,
      wmsLocations.locationCode,
      wmsStock.lwin18,
      wmsStock.caseConfig,
      wmsStock.quantityCases,
      wmsLocations.level,
      wmsLocations.storageMethod,
    );

  // Never more than is physically there, nor what an earlier line already took
  const bays = rows
    .map((r) => ({
      ...r,
      cases: Math.max(0, Math.min(r.heldCases, r.physicalCases) - (used.get(r.stockId) ?? 0)),
    }))
    .filter((r) => r.cases > 0)
    .sort(
      (a, b) =>
        Number(a.onPallet) - Number(b.onPallet) ||
        a.level.localeCompare(b.level, undefined, { numeric: true }) ||
        b.cases - a.cases,
    );

  if (bays.length < 2) return null;
  const covered = bays.reduce((sum, b) => sum + b.cases, 0);
  if (covered < casesNeeded) return null;

  const plan: { stockId: string; locationId: string; locationCode: string; lwin18: string; caseConfig: number | null; cases: number }[] = [];
  let remaining = casesNeeded;
  for (const bay of bays) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, bay.cases);
    plan.push({
      stockId: bay.stockId,
      locationId: bay.locationId,
      locationCode: bay.locationCode,
      lwin18: bay.lwin18,
      caseConfig: bay.caseConfig,
      cases: take,
    });
    remaining -= take;
  }

  // One bay was enough after all: leave it to the usual path
  if (plan.length < 2) return null;
  for (const p of plan) used.set(p.stockId, (used.get(p.stockId) ?? 0) + p.cases);
  return plan;
};

export default planHeldPicks;
