import { and, eq, ne, sql } from 'drizzle-orm';

import { wmsStock, wmsStockReservations } from '@/database/schema';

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
 * Only by-the-bottle holds are lent, and only when every bottle they are for
 * fits in what this pick leaves over. Their cases are given back to available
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
 * @param db - The surrounding transaction
 * @returns The holds lent, or null when they cannot be (the pick stays blocked)
 */
const borrowBottleHolds = async ({
  stockId,
  orderId,
  pack,
  leftover,
  db,
}: {
  stockId: string;
  orderId: string;
  pack: number;
  leftover: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any;
}) => {
  const others: { id: string; quantityCases: number; quantityBottles: number | null }[] = await db
    .select({
      id: wmsStockReservations.id,
      quantityCases: wmsStockReservations.quantityCases,
      quantityBottles: wmsStockReservations.quantityBottles,
    })
    .from(wmsStockReservations)
    .where(
      and(
        eq(wmsStockReservations.stockId, stockId),
        ne(wmsStockReservations.orderId, orderId),
        eq(wmsStockReservations.status, 'active'),
      ),
    )
    .for('update');

  if (others.length === 0 || pack <= 1) return null;
  if (others.some((hold) => hold.quantityBottles == null)) return null;

  const bottles = others.reduce((sum, hold) => sum + (hold.quantityBottles ?? 0), 0);
  if (bottles > leftover) return null;

  const cases = others.reduce((sum, hold) => sum + hold.quantityCases, 0);

  if (cases > 0) {
    await db
      .update(wmsStock)
      .set({
        reservedCases: sql`GREATEST(${wmsStock.reservedCases} - ${cases}, 0)`,
        availableCases: sql`${wmsStock.availableCases} + ${cases}`,
        updatedAt: new Date(),
      })
      .where(eq(wmsStock.id, stockId));
  }

  return others.map((hold) => ({
    id: hold.id,
    quantityCases: hold.quantityCases,
    bottles: hold.quantityBottles ?? 0,
  })) satisfies BorrowedHold[];
};

export default borrowBottleHolds;
