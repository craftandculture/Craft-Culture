import isBlank from './isBlank';
import type { StockCheckStockRow } from '../types/StockCheck';

/**
 * The wine a line holds, whatever its pack: the LWIN18 without its pack
 * digits, so `1164939-2018-06-00750` and `1164939-2018-01-00750` match
 *
 * @example
 *   wineKey('1164939-2018-06-00750'); // '1164939-2018-00750'
 */
export const wineKey = (lwin18: string) => {
  const parts = lwin18.split('-');
  return parts.length < 4 ? lwin18 : [...parts.slice(0, -2), parts[parts.length - 1]].join('-');
};

/**
 * Index every BOE on record by owner and wine, so a repacked or split line
 * can take the customs record its original pack carries
 *
 * A 1x line cut from a 6x case is the same wine that came in under the same
 * BOE. Only an owner's own lines count, and only a single distinct BOE: two
 * imports of one wine under different BOEs cannot be told apart, so those
 * still go to a person.
 *
 * @example
 *   const lookup = boeFromSameWine(inputs.stock);
 *   lookup(row); // { boe: '20260503000037', from: '1164939-2018-06-00750' } or null
 *
 * @param stock - Every stock line in the run
 * @returns A lookup giving a blank line's BOE, or null when none or several
 */
const boeFromSameWine = (stock: StockCheckStockRow[]) => {
  const byWine = new Map<string, Map<string, string>>();

  for (const row of stock) {
    if (isBlank(row.reExportBoeNumber)) continue;
    const key = `${row.ownerId}|${wineKey(row.lwin18)}`;
    const boes = byWine.get(key) ?? new Map<string, string>();
    boes.set(row.reExportBoeNumber!.trim(), row.lwin18);
    byWine.set(key, boes);
  }

  return (row: StockCheckStockRow) => {
    const boes = byWine.get(`${row.ownerId}|${wineKey(row.lwin18)}`);
    if (!boes || boes.size !== 1) return null;
    const [boe, from] = [...boes][0]!;
    return { boe, from };
  };
};

export default boeFromSameWine;
