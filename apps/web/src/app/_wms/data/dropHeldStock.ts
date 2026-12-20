import getCollectorStockHolds from './getCollectorStockHolds';

/**
 * Leave out stock held for its owner, so no screen points a picker at it
 *
 * Pick lists, re-sync and the scanner already refuse held wine (see
 * getCollectorStockHolds). The order screens did not: on 19 Dec 2026 SO-00337
 * (a City Drinks purchase) showed Tignanello 2012 at B-05-01 and 2015 at
 * A-05-00, Jon de Jager's held cases, while C&C's own sat in B-03-01. One
 * rule for every screen that names a bay.
 *
 * @example
 *   const free = await dropHeldStock(rows, { ownerId: ownDelivery?.ownerId });
 *
 * @param rows - Stock rows with id, owner, LWIN18 and the not-for-sale flag
 * @param options.ownerId - A member's own delivery: their own rows are theirs to take
 * @returns The rows a picker may be sent to
 */
const dropHeldStock = async <
  T extends { id: string; ownerId: string | null; lwin18: string; notForSale: boolean | null },
>(
  rows: T[],
  options?: { ownerId?: string | null },
) => {
  if (!rows.some((row) => row.notForSale)) return rows;
  const holds = await getCollectorStockHolds(rows);
  return rows.filter(
    (row) => !holds.isHeld(row) || (!!options?.ownerId && row.ownerId === options.ownerId),
  );
};

export default dropHeldStock;
