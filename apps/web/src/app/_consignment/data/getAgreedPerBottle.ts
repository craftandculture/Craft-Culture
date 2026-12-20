import { and, desc, eq, inArray, ne } from 'drizzle-orm';

import db from '@/database/client';
import { saleMandateLots, saleMandates } from '@/database/schema';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface AgreedPrice {
  /** The agreed price per bottle in USD, at the FX it was agreed at */
  perBottleUsd: number;
  /** The price as agreed, in its own currency, where not USD */
  perBottleLocal: number | null;
  currency: string;
  fxRate: number | null;
  mandateNumber: string;
}

/**
 * The price agreed with an owner for the stock a line came from
 *
 * An owner's agreed price lives on their offer (sale mandate): the EUR price
 * agreed with C&C, converted at the FX of the shipment the wine arrived on
 * (adminRecordAgreedPrices). It is what C&C owes them for a bottle, so a
 * settlement owes it ahead of the Pricing Manager's landed cost, which adds
 * C&C's own freight and so overpaid the owner by it.
 *
 * Matched on the stock row through the offer's lots first; then on the exact
 * wine for the same owner, where the price was agreed in a foreign currency at
 * a recorded rate. A withdrawn or draft offer is not an agreement.
 *
 * @example
 *   const agreed = await getAgreedPerBottle(ownerId, [{ stockId, lwin18 }]);
 *   agreed.get(stockId)?.perBottleUsd;
 *
 * @param ownerId - The owner owed
 * @param lines - The stock rows and wines sold
 * @param executor - An open transaction, when called inside one
 * @returns Stock id → the agreed price, for lines that have one
 */
const getAgreedPerBottle = async (
  ownerId: string,
  lines: { stockId: string | null; lwin18: string }[],
  executor: Tx | typeof db = db,
) => {
  const result = new Map<string, AgreedPrice>();
  const stockIds = [
    ...new Set(lines.map((line) => line.stockId).filter((id): id is string => !!id)),
  ];
  const lwins = [...new Set(lines.map((line) => line.lwin18))];
  if (lwins.length === 0) return result;

  const agreed = and(
    eq(saleMandates.ownerId, ownerId),
    ne(saleMandates.status, 'withdrawn'),
    ne(saleMandates.status, 'draft'),
  );

  const [byLot, byWine] = await Promise.all([
    stockIds.length
      ? executor
          .select({
            stockId: saleMandateLots.stockId,
            perBottleUsd: saleMandates.askPerBottleUsd,
            perBottleLocal: saleMandates.askPerBottleLocal,
            currency: saleMandates.askCurrency,
            fxRate: saleMandates.askFxRate,
            mandateNumber: saleMandates.mandateNumber,
          })
          .from(saleMandateLots)
          .innerJoin(saleMandates, eq(saleMandates.id, saleMandateLots.mandateId))
          .where(and(agreed, inArray(saleMandateLots.stockId, stockIds)))
          .orderBy(desc(saleMandates.updatedAt))
      : Promise.resolve([]),
    executor
      .select({
        lwin18: saleMandates.lwin18,
        perBottleUsd: saleMandates.askPerBottleUsd,
        perBottleLocal: saleMandates.askPerBottleLocal,
        currency: saleMandates.askCurrency,
        fxRate: saleMandates.askFxRate,
        mandateNumber: saleMandates.mandateNumber,
      })
      .from(saleMandates)
      .where(and(agreed, inArray(saleMandates.lwin18, lwins), ne(saleMandates.askCurrency, 'USD')))
      .orderBy(desc(saleMandates.updatedAt)),
  ]);

  const toAgreed = (row: AgreedPrice): AgreedPrice => ({
    perBottleUsd: row.perBottleUsd,
    perBottleLocal: row.perBottleLocal,
    currency: row.currency,
    fxRate: row.fxRate,
    mandateNumber: row.mandateNumber,
  });

  for (const line of lines) {
    if (!line.stockId) continue;
    // Newest first, so the first match is the current agreement
    const lot = byLot.find((row) => row.stockId === line.stockId && row.perBottleUsd > 0);
    const wine = byWine.find(
      (row) => row.lwin18 === line.lwin18 && row.perBottleUsd > 0 && (row.fxRate ?? 0) > 0,
    );
    const match = lot ?? wine;
    if (match) result.set(line.stockId, toAgreed(match));
  }

  return result;
};

export default getAgreedPerBottle;
