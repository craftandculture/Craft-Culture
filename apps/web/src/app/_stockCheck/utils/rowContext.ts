import type { StockCheckContext, StockCheckStockRow } from '../types/StockCheck';

/**
 * The wine, bay, owner and cases a review card shows for a stock row
 *
 * @param row - The stock row
 * @returns The card's context line
 */
const rowContext = (row: StockCheckStockRow): StockCheckContext => ({
  productName: row.productName,
  lwin18: row.lwin18,
  locationCode: row.locationCode,
  ownerName: row.ownerName,
  cases: row.quantityCases,
});

export default rowContext;
