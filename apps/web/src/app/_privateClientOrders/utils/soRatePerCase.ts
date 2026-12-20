import { DEFAULT_EXCHANGE_RATES } from '@/lib/pricing/defaults';
import { calculatePCOAdmin } from '@/lib/pricing/pricingEngine';
import type { PCOPricingVariables } from '@/lib/pricing/types';

/**
 * What the distributor is billed for one unit of a PCO line: the Zoho rate
 *
 * Landed Duty Free on the agreed line price: the price ÷ (1 − C&C margin),
 * plus the handling fee on the unit's bottles, rounded to the cent because
 * that is the rate Zoho holds and multiplies by the quantity.
 *
 * One definition for the sales order, the order's own subtotal and the
 * distributor's view, so all three agree to the cent. The handling is charged
 * even when the wine has no value on the line (an owner delivery whose value
 * was not found): the bottles are still handled.
 *
 * @example
 *   // $1,000 a case of 6 at 10% margin and $2.50 handling
 *   soRatePerCase(1000, 6, variables); // 1126.11 = 1000 ÷ 0.9 + 15
 *
 * @param pricePerCaseUsd - The agreed line price for one unit
 * @param pack - Bottles in one unit
 * @param variables - The order's effective PCO variables
 * @returns The rate per unit, in USD to the cent
 */
const soRatePerCase = (
  pricePerCaseUsd: number,
  pack: number,
  variables: PCOPricingVariables,
) =>
  Math.round(
    calculatePCOAdmin(
      Math.max(0, Number(pricePerCaseUsd) || 0),
      variables,
      DEFAULT_EXCHANGE_RATES,
      false,
      Math.max(0, pack),
    ).landedDutyFree * 100,
  ) / 100;

export default soRatePerCase;
