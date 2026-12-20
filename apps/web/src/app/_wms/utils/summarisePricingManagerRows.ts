import pricePricingManagerRow from './pricePricingManagerRow';
import type { PricingManagerRates, PricingManagerRowInput } from './pricePricingManagerRow';
import pricingRowFlags from './pricingRowFlags';
import type { StockLotCost } from './stockLotCosts';

export interface PricingManagerSummaryRow extends PricingManagerRowInput {
  lwin18: string;
  /** Bottles on hand */
  bottles: number;
  /** The row owner's stored PC price for this wine, if any */
  ownerPcPrice?: number | null;
  /**
   * Each stock row's own lot cost (see stockLotCosts). Without it every
   * bottle is valued at the row's price cost.
   */
  lots?: StockLotCost[];
}

/**
 * One holding's value: its bottles at each lot's landed cost, and at the one
 * In Bond and PC price the holding sells at
 *
 * The Pricing Manager tiles and the Stock Explorer valuation both add these
 * up. Cost is per lot because that is what the bottles cost; the prices are
 * per holding because that is what they sell for.
 *
 * @example
 *   valuePricingRow(row, PRICE_LIST_RATES).cost;
 */
export const valuePricingRow = (
  row: PricingManagerSummaryRow,
  rates: PricingManagerRates,
) => {
  const priced = pricePricingManagerRow(row, rates);
  const lots = row.lots?.length
    ? row.lots
    : [{ importPricePerBottle: row.importPricePerBottle ?? null, systemLogistics: row.systemLogistics ?? 0, bottles: row.bottles }];
  const bottles = lots.reduce((sum, lot) => sum + Math.max(lot.bottles, 0), 0);

  let cost = 0;
  let costedBottles = 0;

  for (const lot of lots) {
    const lotLanded = pricePricingManagerRow(
      { ...row, importPricePerBottle: lot.importPricePerBottle, systemLogistics: lot.systemLogistics },
      rates,
    ).landed;

    if (lotLanded != null) {
      cost += lot.bottles * lotLanded;
      costedBottles += lot.bottles;
    }
  }

  const { inBond, sellPrice } = priced;

  return {
    priced,
    bottles,
    /** Bottles at their own lots' landed cost; null when no lot has a cost */
    cost: costedBottles > 0 ? cost : null,
    inBondValue: inBond != null && inBond > 0 ? bottles * inBond : null,
    pcValue: sellPrice != null && sellPrice > 0 ? bottles * sellPrice : null,
  };
};

/**
 * The Pricing Manager KPI tiles, summed from the same per-row prices the table shows
 *
 * The tiles used to be worked out in SQL with their own model: margin tiers
 * picked by landed cost, and PC priced on landed rather than on the In Bond
 * price. The rows, the export and the price list never used either, so the
 * tiles and the rows disagreed. Every figure here is a row priced by
 * pricePricingManagerRow, multiplied by its bottles and added up; stock at
 * cost takes each lot at its own cost (valuePricingRow).
 *
 * @example
 *   const tiles = summarisePricingManagerRows(rows, rates);
 *   tiles.inBondValue; // sum of bottles × In Bond
 */
const summarisePricingManagerRows = (
  rows: PricingManagerSummaryRow[],
  rates: Omit<PricingManagerRates, 'ownerPcPrice'>,
) => {
  const wines = new Set<string>();
  let stockAtCost = 0;
  let inBondValue = 0;
  let inBondCost = 0;
  let pcValue = 0;
  let unpricedCount = 0;
  let belowCostCount = 0;

  for (const row of rows) {
    wines.add(row.lwin18);
    const value = valuePricingRow(row, {
      ...rates,
      ownerPcPrice: rates.ownerSelected ? (row.ownerPcPrice ?? null) : null,
    });

    if (value.cost != null) stockAtCost += value.cost;
    if (value.inBondValue != null && value.cost != null) {
      inBondValue += value.inBondValue;
      inBondCost += value.cost;
    }
    if (value.pcValue != null) pcValue += value.pcValue;

    // The same tests the filter chips and the red rows use
    const flags = pricingRowFlags(value.priced);
    if (flags.unpriced) unpricedCount += 1;
    if (flags.belowCost) belowCostCount += 1;
  }

  const round = (v: number) => Math.round(v * 100) / 100;
  const potentialGrossProfit = inBondValue - inBondCost;

  return {
    totalProducts: wines.size,
    stockAtCost: round(stockAtCost),
    inBondValue: round(inBondValue),
    pcValue: round(pcValue),
    potentialGrossProfit: round(potentialGrossProfit),
    /** In Bond against landed, value-weighted, over the rows with an In Bond price */
    blendedMargin:
      inBondValue > 0
        ? Math.round((potentialGrossProfit / inBondValue) * 1000) / 10
        : null,
    unpricedCount,
    belowCostCount,
  };
};

export default summarisePricingManagerRows;
