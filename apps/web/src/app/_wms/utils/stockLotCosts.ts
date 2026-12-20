import type { StockPricingRaw } from './stockPricingInput';
import stockPricingInput from './stockPricingInput';

/** One stock row's own lot, as `getStockValuationRows` selects it */
export interface StockLotRaw {
  productCost: number | string | null;
  landedCost: number | string | null;
  ownLine: boolean | null;
  /** Bottles on hand in this stock row, loose ones included */
  bottles: number | string | null;
  /** Cases on hand in this stock row */
  cases?: number | string | null;
}

/** A lot resolved to what it is costed at, ready to price */
export interface StockLotCost {
  importPricePerBottle: number | null;
  systemLogistics: number;
  bottles: number;
}

/**
 * Each stock row of a `(wine, owner)` group costed from its OWN lot
 *
 * A wine is priced from one lot, but it is worth what each lot cost: valuing
 * every bottle at the newest lot's cost put Alain's Fourrier, bought at $170
 * and $282, entirely at $170. The row's typed import, override and owner
 * figures apply to every lot as they do to the price; only the invoice and
 * freight change.
 *
 * @example
 *   stockLotCosts(group, group.lots);
 *   // [{ importPricePerBottle: 282.07, systemLogistics: 47.93, bottles: 6 }, …]
 *
 * @param group - The group as stockPricingSelect returns it
 * @param lots - Its stock rows' own lots
 * @returns One cost per lot
 */
const stockLotCosts = (
  group: StockPricingRaw,
  lots: StockLotRaw[] | null | undefined,
): StockLotCost[] =>
  (lots ?? []).map((lot) => {
    const cost = stockPricingInput({
      ...group,
      lotProductCost: lot.productCost,
      lotLandedCost: lot.landedCost,
      lotOwnLine: lot.ownLine,
    });

    return {
      importPricePerBottle: cost.importPricePerBottle,
      systemLogistics: cost.systemLogistics,
      bottles: Math.max(Number(lot.bottles) || 0, 0),
    };
  });

export default stockLotCosts;
