import { and, eq, ne, sql } from 'drizzle-orm';

import {
  wmsStock,
  wmsStockReservations,
  zohoSalesOrderItems,
} from '@/database/schema';

import { readOrderedPackOrNull } from './readOrderedPack';

export interface BorrowedHold {
  id: string;
  quantityCases: number;
  bottles: number;
}

/**
 * Free a case another bottle order is holding, so this bottle pick can open it
 *
 * A by-the-bottle line holds a whole case. Château Nenin 2022 at C-03-00 was
 * one 6-pack held for SO-00293's single bottle, and SO-00306's single bottle
 * could not be picked from it: five bottles spare, and the scanner said the
 * case was reserved for another order (4 Dec 2026).
 *
 * Only by-the-bottle holds are lent, only as many as the pick needs, and only
 * when every bottle they are for fits in what this pick leaves over. Their cases are given back to available
 * here; `rehomeBottleHolds` then moves the holds onto the single-bottle row the
 * leftover goes to. A hold for whole cases is never touched.
 *
 * @example
 *   const borrowed = await borrowBottleHolds({ stockId, orderId, pack: 6, leftover: 5, db: tx });
 *
 * @param stockId - The case row being opened
 * @param orderId - The order being picked; its own holds are not lent
 * @param pack - Bottles per case on the row
 * @param leftover - Bottles left over after this pick
 * @param casesShort - Cases this pick needs beyond what is free or its own
 * @param db - The surrounding transaction
 * @returns The holds lent, or null when they cannot be (the pick stays blocked)
 */
const borrowBottleHolds = async ({
  stockId,
  orderId,
  pack,
  leftover,
  casesShort,
  db,
}: {
  stockId: string;
  orderId: string;
  pack: number;
  leftover: number;
  /** Cases this pick needs beyond what is free or held for its own order */
  casesShort: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any;
}) => {
  const others: {
    id: string;
    quantityCases: number;
    quantityBottles: number | null;
    unit: string | null;
    sku: string | null;
    description: string | null;
    quantity: number | null;
  }[] = await db
    .select({
      id: wmsStockReservations.id,
      quantityCases: wmsStockReservations.quantityCases,
      quantityBottles: wmsStockReservations.quantityBottles,
      unit: zohoSalesOrderItems.unit,
      sku: zohoSalesOrderItems.sku,
      description: zohoSalesOrderItems.description,
      quantity: zohoSalesOrderItems.quantity,
    })
    .from(wmsStockReservations)
    .leftJoin(
      zohoSalesOrderItems,
      and(
        eq(zohoSalesOrderItems.id, wmsStockReservations.orderItemId),
        eq(wmsStockReservations.orderType, 'zoho'),
      ),
    )
    .where(
      and(
        eq(wmsStockReservations.stockId, stockId),
        ne(wmsStockReservations.orderId, orderId),
        eq(wmsStockReservations.status, 'active'),
      ),
    )
    .for('update', { of: wmsStockReservations });

  if (others.length === 0 || pack <= 1) return null;

  /*
    Holds made before a "1x75cl" line counted as by the bottle carry no bottle
    figure; their order line says what they are for. Anything that reads as
    whole cases of this pack is not lent.
  */
  const bottlesOf = (hold: (typeof others)[number]) => {
    if (hold.quantityBottles != null) return hold.quantityBottles;
    if (hold.quantity == null) return null;
    if (/^bottle/i.test((hold.unit ?? '').trim())) return hold.quantity;
    const ordered = readOrderedPackOrNull(hold.sku, hold.description);
    return ordered != null && ordered < pack ? ordered * hold.quantity : null;
  };

  const needs = others.map((hold) => ({ hold, bottles: bottlesOf(hold) }));

  /*
    Only as many holds as free the cases this pick is short, smallest first,
    so a bay with seven held cases can still be opened for one bottle. A hold
    sharing a case (0 cases of its own) depends on the case holders, so where
    there is one, every hold on the row is lent and moved together.
  */
  const sharing = needs.some(({ hold }) => hold.quantityCases === 0);
  const lent: typeof needs = [];
  let freed = 0;

  for (const need of sharing ? needs : [...needs].sort((a, b) => (a.bottles ?? Infinity) - (b.bottles ?? Infinity))) {
    if (!sharing && freed >= casesShort) break;
    lent.push(need);
    freed += need.hold.quantityCases;
  }

  if (freed < casesShort) return null;
  if (lent.some(({ bottles }) => bottles == null)) return null;

  const bottles = lent.reduce((sum, { bottles: b }) => sum + (b ?? 0), 0);
  if (bottles > leftover) return null;

  if (freed > 0) {
    await db
      .update(wmsStock)
      .set({
        reservedCases: sql`GREATEST(${wmsStock.reservedCases} - ${freed}, 0)`,
        availableCases: sql`${wmsStock.availableCases} + ${freed}`,
        updatedAt: new Date(),
      })
      .where(eq(wmsStock.id, stockId));
  }

  return lent.map(({ hold, bottles: b }) => ({
    id: hold.id,
    quantityCases: hold.quantityCases,
    bottles: b ?? 0,
  })) satisfies BorrowedHold[];
};

export default borrowBottleHolds;
