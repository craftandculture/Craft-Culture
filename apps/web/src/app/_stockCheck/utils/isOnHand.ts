import type { StockCheckStockRow } from '../types/StockCheck';

/**
 * Whether a stock row holds anything, in our own building
 *
 * Wine placed with a distributor (a consignment location) is still owned but
 * is theirs to count and sell, so the checks leave it alone.
 *
 * @param row - The stock row
 * @returns True when it has cases or loose bottles in one of our bays
 */
const isOnHand = (row: StockCheckStockRow) =>
  (row.quantityCases > 0 || row.openBottles > 0) && row.locationType !== 'consignment';

export default isOnHand;
