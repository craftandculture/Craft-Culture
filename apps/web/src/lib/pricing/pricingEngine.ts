import {
  DEFAULT_B2B_VARIABLES,
  DEFAULT_EXCHANGE_RATES,
  DEFAULT_PCO_VARIABLES,
  DEFAULT_POCKET_CELLAR_VARIABLES,
} from './defaults';
import type {
  B2BPricingResultAdmin,
  B2BPricingVariables,
  ExchangeRates,
  LogisticsType,
  PCOPricingResultAdmin,
  PCOPricingResultPartner,
  PCOPricingVariables,
  PocketCellarPricingResultAdmin,
  PocketCellarPricingResultPartner,
  PocketCellarPricingVariables,
  ProductSourceType,
} from './types';

/**
 * Apply a margin percentage using division
 *
 * Margin = Price ÷ (1 - margin%)
 * Example: 2.5% margin = Price ÷ 0.975
 *
 * @param price - The base price
 * @param marginPercent - The margin percentage (e.g., 2.5 for 2.5%)
 * @returns The price after margin applied
 */
const applyMargin = (price: number, marginPercent: number) => {
  return price / (1 - marginPercent / 100);
};

/**
 * Round to 2 decimal places
 */
const round2 = (value: number) => {
  return Math.round(value * 100) / 100;
};

// ============================================================================
// PCO Module Calculations
// ============================================================================

/**
 * The PCO value chain at full precision, nothing rounded
 *
 * Every step is charged on the running total, not on the wine alone (Sophie,
 * 7 December 2026), so the release quote, the order and the distributor's
 * breakdown all come out of this one function:
 *
 * 1. C&C margin = wine ÷ (1 − C&C%) − wine (a true margin)
 * 2. Handling = per bottle, after the margin, so none is taken on it
 * 3. C&C price (landed duty free) = wine + 1 + 2
 * 4. Duty = C&C price × duty%; transfer = C&C price × transfer%
 * 5. Distributor logistics = per bottle (The Bottle Store's AED 5)
 * 6. Distributor margin = (3 + 4 + 5) ÷ (1 − distributor%) − (3 + 4 + 5)
 * 7. VAT = (3 + 4 + 5 + 6) × VAT%
 *
 * Callers that add lines together sum these raw figures and round once, so a
 * basket priced as one and the same basket priced line by line agree.
 *
 * @param supplierPriceUsd - The wine's price for the bottles priced
 * @param variables - The margins, rates and per-bottle amounts
 * @param bottles - How many bottles the price is for (per-bottle amounts only)
 */
const calculatePCOChain = (
  supplierPriceUsd: number,
  variables: PCOPricingVariables = DEFAULT_PCO_VARIABLES,
  bottles: number = 0,
) => {
  const count = Math.max(0, bottles);

  const afterCcMargin = applyMargin(supplierPriceUsd, variables.ccMarginPercent);
  const ccMarginAmount = afterCcMargin - supplierPriceUsd;

  const handlingPerBottleUsd = variables.handlingPerBottleUsd ?? 0;
  const handlingAmount = handlingPerBottleUsd * count;
  const landedDutyFree = afterCcMargin + handlingAmount;

  const importDutyAmount = landedDutyFree * (variables.importDutyPercent / 100);
  const transferCostAmount = landedDutyFree * (variables.transferCostPercent / 100);

  /*
    The distributor's own logistics, inside the chain after duty and before
    its margin, so its margin is taken on it and VAT after that.
  */
  const distributorLogisticsPerBottleUsd = variables.distributorLogisticsPerBottleUsd ?? 0;
  const distributorLogisticsAmount = distributorLogisticsPerBottleUsd * count;

  const dutyPaidLanded =
    landedDutyFree + importDutyAmount + transferCostAmount + distributorLogisticsAmount;

  const afterDistributor = applyMargin(dutyPaidLanded, variables.distributorMarginPercent);
  const distributorMarginAmount = afterDistributor - dutyPaidLanded;

  const vatAmount = afterDistributor * (variables.vatPercent / 100);
  const finalPriceUsd = afterDistributor + vatAmount;

  return {
    supplierPriceUsd,
    ccMarginAmount,
    handlingPerBottleUsd,
    handlingAmount,
    landedDutyFree,
    importDutyAmount,
    transferCostAmount,
    distributorLogisticsPerBottleUsd,
    distributorLogisticsAmount,
    dutyPaidLanded,
    distributorMarginAmount,
    afterDistributor,
    vatAmount,
    finalPriceUsd,
  };
};

/**
 * Calculate PCO pricing with full admin breakdown
 *
 * The chain in `calculatePCOChain`, each figure rounded to the cent for
 * display. Totals across lines should sum the chain, not these.
 *
 * @param supplierPriceUsd - The wine's price for the bottles priced
 * @param variables - The margins, rates and per-bottle amounts
 * @param exchangeRates - For the AED figure
 * @param isBespoke - Recorded on the result
 * @param bottles - How many bottles the supplier price is for (per-bottle amounts only)
 */
const calculatePCOAdmin = (
  supplierPriceUsd: number,
  variables: PCOPricingVariables = DEFAULT_PCO_VARIABLES,
  exchangeRates: ExchangeRates = DEFAULT_EXCHANGE_RATES,
  isBespoke: boolean = false,
  bottles: number = 0,
): PCOPricingResultAdmin => {
  const chain = calculatePCOChain(supplierPriceUsd, variables, bottles);
  const finalPriceAed = chain.finalPriceUsd * exchangeRates.usdToAed;

  return {
    supplierPriceUsd: round2(supplierPriceUsd),
    ccMarginPercent: variables.ccMarginPercent,
    ccMarginAmount: round2(chain.ccMarginAmount),
    handlingPerBottleUsd: chain.handlingPerBottleUsd,
    handlingAmount: round2(chain.handlingAmount),
    landedDutyFree: round2(chain.landedDutyFree),
    importDutyPercent: variables.importDutyPercent,
    importDutyAmount: round2(chain.importDutyAmount),
    transferCostPercent: variables.transferCostPercent,
    transferCostAmount: round2(chain.transferCostAmount),
    distributorLogisticsPerBottleUsd: chain.distributorLogisticsPerBottleUsd,
    distributorLogisticsAmount: round2(chain.distributorLogisticsAmount),
    dutyPaidLanded: round2(chain.dutyPaidLanded),
    distributorMarginPercent: variables.distributorMarginPercent,
    distributorMarginAmount: round2(chain.distributorMarginAmount),
    afterDistributor: round2(chain.afterDistributor),
    vatPercent: variables.vatPercent,
    vatAmount: round2(chain.vatAmount),
    finalPriceUsd: round2(chain.finalPriceUsd),
    finalPriceAed: round2(finalPriceAed),
    isBespoke,
    usdToAedRate: exchangeRates.usdToAed,
  };
};

/**
 * The supplier price that gives a client price, the PCO formula run backwards
 *
 * For an order where the client's price is agreed first (Filippo's PCO-99):
 * type what the client pays, incl. VAT, and the line price follows. Each step
 * of `calculatePCOAdmin` is a fixed multiplier or a fixed amount, so the
 * inverse is exact before rounding.
 *
 * @example
 *   supplierPriceForFinalPrice(1000, DEFAULT_PCO_VARIABLES); // ≈ 711.33
 *
 * @param finalPriceUsd - What the client pays, incl. VAT
 * @param variables - The margins, rates and handling fee
 * @param bottles - How many bottles the price is for (handling only)
 */
const supplierPriceForFinalPrice = (
  finalPriceUsd: number,
  variables: PCOPricingVariables = DEFAULT_PCO_VARIABLES,
  bottles: number = 0,
) => {
  const afterDistributor = finalPriceUsd / (1 + variables.vatPercent / 100);
  const dutyPaidLanded = afterDistributor * (1 - variables.distributorMarginPercent / 100);
  const distributorLogistics =
    (variables.distributorLogisticsPerBottleUsd ?? 0) * Math.max(0, bottles);
  const landedDutyFree =
    (dutyPaidLanded - distributorLogistics) /
    (1 + variables.importDutyPercent / 100 + variables.transferCostPercent / 100);
  const afterCcMargin =
    landedDutyFree - (variables.handlingPerBottleUsd ?? 0) * Math.max(0, bottles);

  return afterCcMargin * (1 - variables.ccMarginPercent / 100);
};

/**
 * Calculate PCO pricing with consolidated partner view
 *
 * Partners see:
 * - Subtotal (hides internal margins - shows Landed Duty Free)
 * - Duty (import duty amount)
 * - Logistics (transfer cost)
 * - VAT
 * - Total
 */
const calculatePCOPartner = (
  supplierPriceUsd: number,
  variables: PCOPricingVariables = DEFAULT_PCO_VARIABLES,
  exchangeRates: ExchangeRates = DEFAULT_EXCHANGE_RATES,
  bottles: number = 0,
): PCOPricingResultPartner => {
  const adminResult = calculatePCOAdmin(supplierPriceUsd, variables, exchangeRates, false, bottles);

  return {
    subtotalUsd: adminResult.landedDutyFree,
    dutyUsd: adminResult.importDutyAmount,
    logisticsUsd: round2(adminResult.transferCostAmount + adminResult.distributorLogisticsAmount),
    vatUsd: adminResult.vatAmount,
    totalUsd: adminResult.finalPriceUsd,
    totalAed: adminResult.finalPriceAed,
  };
};

// ============================================================================
// B2B Module Calculations
// ============================================================================

/**
 * Calculate B2B pricing
 *
 * Formula:
 * 1. Final B2B Price = Supplier Price ÷ (1 - C&C Margin%)
 */
const calculateB2BAdmin = (
  supplierPriceUsd: number,
  variables: B2BPricingVariables = DEFAULT_B2B_VARIABLES,
  exchangeRates: ExchangeRates = DEFAULT_EXCHANGE_RATES,
): B2BPricingResultAdmin => {
  // Step 1: Apply C&C Margin
  const finalPriceUsd = applyMargin(supplierPriceUsd, variables.ccMarginPercent);
  const ccMarginAmount = finalPriceUsd - supplierPriceUsd;
  const finalPriceAed = finalPriceUsd * exchangeRates.usdToAed;

  return {
    supplierPriceUsd: round2(supplierPriceUsd),
    ccMarginPercent: variables.ccMarginPercent,
    ccMarginAmount: round2(ccMarginAmount),
    finalPriceUsd: round2(finalPriceUsd),
    finalPriceAed: round2(finalPriceAed),
    usdToAedRate: exchangeRates.usdToAed,
  };
};

// ============================================================================
// Pocket Cellar Module Calculations
// ============================================================================

/**
 * Determine logistics type and cost based on product source
 */
const getLogisticsInfo = (
  productSource: ProductSourceType,
  variables: PocketCellarPricingVariables,
): { type: LogisticsType; perBottle: number } => {
  if (productSource === 'cultx') {
    return { type: 'air', perBottle: variables.logisticsAirPerBottle };
  }
  // local_inventory - already in UAE, no import logistics needed
  return { type: 'none', perBottle: 0 };
};

/**
 * Calculate Pocket Cellar pricing with full admin breakdown
 *
 * Formula:
 * 1. After C&C = Supplier Price ÷ (1 - C&C Margin%)
 * 2. Landed Duty Free = After C&C + Logistics (if international)
 * 3. Import Duty = LDF × Duty%
 * 4. Transfer Cost = LDF × Transfer%
 * 5. Duty Paid Landed = LDF + Duty + Transfer
 * 6. After Distributor = DPL ÷ (1 - Distributor Margin%)
 * 7. Sales Commission = After Distributor × Commission%
 * 8. Pre-VAT = After Distributor + Sales Commission
 * 9. VAT = Pre-VAT × VAT%
 * 10. Final = Pre-VAT + VAT
 */
const calculatePocketCellarAdmin = (
  supplierPriceUsd: number,
  productSource: ProductSourceType,
  bottleCount: number = 1,
  variables: PocketCellarPricingVariables = DEFAULT_POCKET_CELLAR_VARIABLES,
  exchangeRates: ExchangeRates = DEFAULT_EXCHANGE_RATES,
): PocketCellarPricingResultAdmin => {
  // Step 1: Apply C&C Margin
  const afterCcMargin = applyMargin(supplierPriceUsd, variables.ccMarginPercent);
  const ccMarginAmount = afterCcMargin - supplierPriceUsd;

  // Step 2: Add Logistics (if international)
  const logisticsInfo = getLogisticsInfo(productSource, variables);
  const logisticsAmount = logisticsInfo.perBottle * bottleCount;
  const landedDutyFree = afterCcMargin + logisticsAmount;

  // Step 3 & 4: Import Duty and Transfer Cost (on Landed Duty Free)
  const importDutyAmount = landedDutyFree * (variables.importDutyPercent / 100);
  const transferCostAmount = landedDutyFree * (variables.transferCostPercent / 100);

  // Step 5: Duty Paid Landed
  const dutyPaidLanded = landedDutyFree + importDutyAmount + transferCostAmount;

  // Step 6: Apply Distributor Margin
  const afterDistributor = applyMargin(dutyPaidLanded, variables.distributorMarginPercent);
  const distributorMarginAmount = afterDistributor - dutyPaidLanded;

  // Step 7: Sales Commission
  const salesCommissionAmount = afterDistributor * (variables.salesCommissionPercent / 100);

  // Step 8: Pre-VAT
  const preVat = afterDistributor + salesCommissionAmount;

  // Step 9: VAT
  const vatAmount = preVat * (variables.vatPercent / 100);

  // Final price
  const finalPriceUsd = preVat + vatAmount;
  const finalPriceAed = finalPriceUsd * exchangeRates.usdToAed;

  return {
    supplierPriceUsd: round2(supplierPriceUsd),
    productSource,
    ccMarginPercent: variables.ccMarginPercent,
    ccMarginAmount: round2(ccMarginAmount),
    afterCcMargin: round2(afterCcMargin),
    logisticsType: logisticsInfo.type,
    logisticsPerBottle: logisticsInfo.perBottle,
    logisticsAmount: round2(logisticsAmount),
    landedDutyFree: round2(landedDutyFree),
    importDutyPercent: variables.importDutyPercent,
    importDutyAmount: round2(importDutyAmount),
    transferCostPercent: variables.transferCostPercent,
    transferCostAmount: round2(transferCostAmount),
    dutyPaidLanded: round2(dutyPaidLanded),
    distributorMarginPercent: variables.distributorMarginPercent,
    distributorMarginAmount: round2(distributorMarginAmount),
    afterDistributor: round2(afterDistributor),
    salesCommissionPercent: variables.salesCommissionPercent,
    salesCommissionAmount: round2(salesCommissionAmount),
    preVat: round2(preVat),
    vatPercent: variables.vatPercent,
    vatAmount: round2(vatAmount),
    finalPriceUsd: round2(finalPriceUsd),
    finalPriceAed: round2(finalPriceAed),
    usdToAedRate: exchangeRates.usdToAed,
  };
};

/**
 * Calculate Pocket Cellar pricing with consolidated partner view
 */
const calculatePocketCellarPartner = (
  supplierPriceUsd: number,
  productSource: ProductSourceType,
  bottleCount: number = 1,
  variables: PocketCellarPricingVariables = DEFAULT_POCKET_CELLAR_VARIABLES,
  exchangeRates: ExchangeRates = DEFAULT_EXCHANGE_RATES,
): PocketCellarPricingResultPartner => {
  const adminResult = calculatePocketCellarAdmin(
    supplierPriceUsd,
    productSource,
    bottleCount,
    variables,
    exchangeRates,
  );

  return {
    subtotalUsd: adminResult.landedDutyFree,
    dutyUsd: adminResult.importDutyAmount,
    logisticsUsd: adminResult.transferCostAmount + adminResult.logisticsAmount,
    vatUsd: adminResult.vatAmount,
    totalUsd: adminResult.finalPriceUsd,
    totalAed: adminResult.finalPriceAed,
  };
};

// ============================================================================
// Exports
// ============================================================================

export {
  applyMargin,
  calculateB2BAdmin,
  calculatePCOAdmin,
  calculatePCOChain,
  calculatePCOPartner,
  calculatePocketCellarAdmin,
  calculatePocketCellarPartner,
  getLogisticsInfo,
  round2,
  supplierPriceForFinalPrice,
};

const pricingEngine = {
  pco: {
    admin: calculatePCOAdmin,
    partner: calculatePCOPartner,
  },
  b2b: {
    admin: calculateB2BAdmin,
  },
  pocketCellar: {
    admin: calculatePocketCellarAdmin,
    partner: calculatePocketCellarPartner,
  },
};

export default pricingEngine;
