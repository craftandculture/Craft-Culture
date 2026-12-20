import { pricingMargin } from '@/app/_wms/utils/pricePricingManagerRow';

/** How far the quoted price may sit from today's In Bond before it is flagged */
export const PRICE_DRIFT_LIMIT = 0.05;

export interface QuoteLineCheck {
  /** Landed cost per bottle, USD; null when the wine has no cost */
  landed: number | null;
  /** Margin on the quoted price over landed, as a % of the price */
  marginPct: number | null;
  /** Quoted at or under what the bottle cost us */
  belowCost: boolean;
  /** Today's catalogue In Bond per bottle; null when it is not listed */
  liveInBond: number | null;
  /** The quoted price is more than 5% away from today's In Bond */
  priceChanged: boolean;
}

/**
 * Cost, margin and price drift for one quote line
 *
 * The margin is the Pricing Manager's own (`pricingMargin`): taken on the
 * selling price, so $100 over a $90 landed cost is 10%, never a mark-up.
 *
 * @example
 *   checkQuoteLine(100, 90, 104); // { marginPct: 10, belowCost: false, priceChanged: false, … }
 *
 * @param quoted - The price per bottle on the quote, USD
 * @param landed - Landed cost per bottle, USD, if known
 * @param liveInBond - Today's catalogue In Bond per bottle, if listed
 * @returns The line's check
 */
const checkQuoteLine = (
  quoted: number,
  landed: number | null | undefined,
  liveInBond: number | null | undefined,
): QuoteLineCheck => {
  const cost = landed != null && landed > 0 ? landed : null;
  const live = liveInBond != null && liveInBond > 0 ? liveInBond : null;
  const price = Number(quoted) || 0;

  return {
    landed: cost,
    marginPct: cost != null ? pricingMargin(cost, price) : null,
    belowCost: cost != null && price <= cost,
    liveInBond: live,
    priceChanged: live != null && Math.abs(price - live) / live > PRICE_DRIFT_LIMIT,
  };
};

export default checkQuoteLine;
