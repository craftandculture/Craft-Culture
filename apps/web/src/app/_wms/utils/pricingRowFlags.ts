import type pricePricingManagerRow from './pricePricingManagerRow';

type PricedRow = ReturnType<typeof pricePricingManagerRow>;

/**
 * What is wrong with a priced row, one definition for the filter chips, the
 * KPI tiles and the row colours
 *
 * The chips were SQL with a model of their own (a typed import only, no
 * logistics, a 0% In Bond default), so "Below cost" and "No import" listed
 * different wines from the ones the tiles counted and the rows turned red.
 *
 * - `noCost`: no cost from any source — invoice, typed import or override
 * - `unpriced`: no private-client price at all
 * - `belowCost`: a PC price at or under the full landed cost
 * - `pcBelowInBond`: a stored PC price now under today's In Bond price
 *
 * @example
 *   pricingRowFlags(pricePricingManagerRow(row, PRICE_LIST_RATES)).belowCost;
 */
const pricingRowFlags = (priced: PricedRow) => {
  const { landed, sellPrice } = priced;

  return {
    noCost: landed == null,
    unpriced: sellPrice == null || sellPrice <= 0,
    belowCost:
      sellPrice != null && sellPrice > 0 && landed != null && sellPrice <= landed,
    pcBelowInBond: priced.pcBelowInBond,
  };
};

/**
 * Whether a holding is on the price list: it has stock a customer may buy
 * (`onPriceListConditions`) and a price to buy it at
 *
 * The one definition the catalogue lists by and the Pricing Manager's "On /
 * Not on price list" chips filter by. The chips used to require a TYPED
 * import price and a release, while the catalogue lists landed wine costed
 * from its invoice or an override without one: the Pricing Manager said 194
 * wines were listed while the list carried 409.
 *
 * A member's live offer lists at its ask even without a cost (priceListPrice
 * floors at it), so it counts as a price.
 *
 * @param priced - The holding priced at the price list's rates
 * @param sellable - It has a row passing onPriceListConditions
 * @param mandateAsk - The highest live offer ask on it, if any
 */
export const isListedHolding = (
  priced: Pick<PricedRow, 'inBond'>,
  sellable: boolean,
  mandateAsk?: number | string | null,
) => sellable && ((priced.inBond ?? 0) > 0 || Number(mandateAsk ?? 0) > 0);

export default pricingRowFlags;
