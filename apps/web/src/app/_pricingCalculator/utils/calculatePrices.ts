import type { CalculationVariables } from '../schemas/calculationVariablesSchema';

interface RawProduct {
  productName: string;
  vintage?: string;
  ukInBondPrice: number;
  inputCurrency: string;
  caseConfig: number;
  bottleSize?: string;
  region?: string;
  producer?: string;
  lwin?: string;
  sourcePriceType?: 'bottle' | 'case';
}

interface CalculatedProduct {
  productName: string;
  vintage: string | null;
  region: string | null;
  producer: string | null;
  bottleSize: string | null;
  caseConfig: number;
  lwin: string | null;
  ukInBondPrice: number;
  inputCurrency: string;

  // B2B pricing
  inBondCaseUsd: number;
  inBondBottleUsd: number;
  inBondCaseAed: number;
  inBondBottleAed: number;

  // D2C pricing
  deliveredCaseUsd: number;
  deliveredBottleUsd: number;
  deliveredCaseAed: number;
  deliveredBottleAed: number;
}

/**
 * Calculate B2B and D2C prices for a product
 *
 * B2B: UK In-Bond → USD → + Margin → + Freight → UAE In-Bond (USD/AED)
 * D2C: B2B + Sales Advisor Margin → + Import Duty → + Local Costs → + VAT → Delivered
 */
const calculatePrices = (
  products: RawProduct[],
  variables: CalculationVariables,
): CalculatedProduct[] => {
  return products.map((product) => {
    const caseConfig = product.caseConfig || 6;

    // Step 0: Normalize to case price if source is per bottle
    let baseCasePrice = product.ukInBondPrice;
    if (product.sourcePriceType === 'bottle') {
      baseCasePrice = product.ukInBondPrice * caseConfig;
    }

    // Step 1: Convert to USD
    let priceUsd = baseCasePrice;

    const currency = product.inputCurrency || variables.inputCurrency;
    if (currency === 'GBP') {
      priceUsd = baseCasePrice * variables.gbpToUsdRate;
    } else if (currency === 'EUR') {
      priceUsd = baseCasePrice * variables.eurToUsdRate;
    }
    // USD stays as-is

    // Step 2: Apply C&C Margin (before freight)
    let marginedPriceUsd: number;
    if (variables.marginType === 'percentage') {
      // Percentage margin: price ÷ (1 - margin%)
      const divisor = 1 - variables.marginPercent / 100;
      marginedPriceUsd = divisor > 0 ? priceUsd / divisor : priceUsd;
    } else {
      // Absolute margin: price + fixed amount
      marginedPriceUsd = priceUsd + variables.marginAbsolute;
    }

    // Step 3: Add freight (per bottle × case config)
    // Support old sessions with shippingMethod/airFreight/seaFreight
    const freightPerBottle = variables.freightPerBottle ?? 2;
    const freightPerCase = freightPerBottle * caseConfig;

    const inBondCaseUsd = marginedPriceUsd + freightPerCase;
    const inBondBottleUsd = inBondCaseUsd / caseConfig;

    // Convert to AED
    const inBondCaseAed = inBondCaseUsd * variables.usdToAedRate;
    const inBondBottleAed = inBondBottleUsd * variables.usdToAedRate;

    // D2C Calculation
    // Step 4: Add Sales Advisor Margin to UAE In-Bond
    // A margin, not a mark-up: price ÷ (1 - margin%), as the C&C margin above.
    // A 10% margin on $100 is $111.11, not $110.
    const advisorDivisor = 1 - variables.salesAdvisorMarginPercent / 100;
    const adjustedInBondUsd =
      advisorDivisor > 0 ? inBondCaseUsd / advisorDivisor : inBondCaseUsd;

    // Step 5: Add Import Duty
    const withDutyUsd = adjustedInBondUsd * (1 + variables.importDutyPercent / 100);

    // Step 6: Add Local Costs
    const withLocalCostsUsd = withDutyUsd + variables.localCosts;

    // Step 7: Add VAT
    const deliveredCaseUsd = withLocalCostsUsd * (1 + variables.vatPercent / 100);
    const deliveredBottleUsd = deliveredCaseUsd / caseConfig;

    // Convert to AED
    const deliveredCaseAed = deliveredCaseUsd * variables.usdToAedRate;
    const deliveredBottleAed = deliveredBottleUsd * variables.usdToAedRate;

    return {
      productName: product.productName,
      vintage: product.vintage ?? null,
      region: product.region ?? null,
      producer: product.producer ?? null,
      bottleSize: product.bottleSize ?? null,
      caseConfig,
      lwin: product.lwin ?? null,
      ukInBondPrice: product.ukInBondPrice,
      inputCurrency: currency,

      inBondCaseUsd,
      inBondBottleUsd,
      inBondCaseAed,
      inBondBottleAed,

      deliveredCaseUsd,
      deliveredBottleUsd,
      deliveredCaseAed,
      deliveredBottleAed,
    };
  });
};

export default calculatePrices;
