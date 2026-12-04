import { eq, inArray, sql } from 'drizzle-orm';

import { wmsStock, wmsStockReservations } from '@/database/schema';

import type { BorrowedHold } from './borrowBottleHolds';

/**
 * Move lent bottle holds onto the single-bottle row a cracked case left behind
 *
 * The other orders keep their bottles: each hold now points at the singles,
 * one "case" per bottle, and those bottles are held rather than available.
 * See `borrowBottleHolds`.
 *
 * @example
 *   await rehomeBottleHolds({ holds: borrowed, singlesId, db: tx });
 *
 * @param holds - The holds lent for this pick
 * @param singlesId - The single-bottle row the leftover went to
 * @param db - The surrounding transaction
 */
const rehomeBottleHolds = async ({
  holds,
  singlesId,
  db,
}: {
  holds: BorrowedHold[];
  singlesId: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any;
}) => {
  if (holds.length === 0) return;

  const [singles] = await db
    .select({ lwin18: wmsStock.lwin18, productName: wmsStock.productName })
    .from(wmsStock)
    .where(eq(wmsStock.id, singlesId));

  const now = new Date();

  for (const hold of holds) {
    await db
      .update(wmsStockReservations)
      .set({
        stockId: singlesId,
        quantityCases: hold.bottles,
        quantityBottles: hold.bottles,
        ...(singles ? { lwin18: singles.lwin18, productName: singles.productName } : {}),
        updatedAt: now,
      })
      .where(eq(wmsStockReservations.id, hold.id));
  }

  const bottles = holds.reduce((sum, hold) => sum + hold.bottles, 0);

  await db
    .update(wmsStock)
    .set({
      reservedCases: sql`${wmsStock.reservedCases} + ${bottles}`,
      availableCases: sql`GREATEST(${wmsStock.availableCases} - ${bottles}, 0)`,
      updatedAt: now,
    })
    .where(inArray(wmsStock.id, [singlesId]));
};

export default rehomeBottleHolds;
