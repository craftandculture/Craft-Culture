import getCatalogueRows from '@/app/_wms/data/getCatalogueRows';
import getLandedCostByWine from '@/app/_wms/data/getLandedCostByWine';
import { lwinPakKeyOf } from '@/app/_wms/utils/lwinPakKey';

export interface QuoteLinePrices {
  /** Landed cost per bottle, USD */
  landed: number | null;
  /** Today's catalogue In Bond per bottle, USD */
  liveInBond: number | null;
}

/**
 * Landed cost and today's In Bond for the wines on a quote
 *
 * Landed comes from the Pricing Manager's own select and price function; In
 * Bond from the catalogue rows the line picker and the price list read, so
 * "price changed since quoted" compares like with like.
 *
 * @example
 *   const prices = await getQuoteLinePrices(['1012781-2012-06-00750']);
 *   prices['1012781-2012-06-00750']; // { landed: 312.5, liveInBond: 347.22 }
 *
 * @param lwin18s - The quote lines' LWIN18s
 * @returns Per LWIN18 as asked for
 */
const getQuoteLinePrices = async (lwin18s: string[]) => {
  const wanted = [...new Set(lwin18s.filter(Boolean))];
  const result: Record<string, QuoteLinePrices> = {};

  if (!wanted.length) return result;

  const [costs, catalogue] = await Promise.all([
    getLandedCostByWine(wanted),
    getCatalogueRows({ includeUnpriced: true }),
  ]);

  const inBond = new Map(catalogue.map((row) => [row.lwin18, row.ibPerBottle]));

  for (const lwin18 of wanted) {
    const live = inBond.get(lwin18);
    result[lwin18] = {
      landed: costs.get(lwinPakKeyOf(lwin18))?.landedPerBottle ?? null,
      liveInBond: live && live > 0 ? live : null,
    };
  }

  return result;
};

export default getQuoteLinePrices;
