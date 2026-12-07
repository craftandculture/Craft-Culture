import USD_TO_AED from '@/lib/currency/usdToAed';
import { calculatePCOChain } from '@/lib/pricing/pricingEngine';

export interface ReleaseRateCard {
  version: string;
  /** Duty, assessed on the declared value at clearance */
  dutyPct: number;
  /** VAT, on the whole released value */
  vatPct: number;
  distributorMarginPct: number;
  /** A fixed distributor charge per bottle, charged with its logistics */
  distributorPerBottle?: number;
  /**
   * The Bottle Store's logistics per bottle, in AED. Where set it replaces the
   * delivery call-out and per-case charge
   */
  distributorLogisticsAed?: number;
  ccMarginPct: number;
  transferPerBottle: number;
  /** Charged once per sealed case that has to be opened */
  repackPerCase: number;
  deliveryFlat: number;
  deliveryPerCase: number;
}

export interface ReleaseVolume {
  bottles: number;
  cases: number;
  /**
   * Sealed cases that have to be broken to make up this quantity.
   *
   * One per line taking a part case, not one per bottle: opening a twelve to
   * take seven is the same work as opening it to take one.
   */
  repackCases: number;
  goodsValueUsd: number;
}

export interface ReleasePricing {
  version: string;
  goodsValueUsd: number;
  dutyUsd: number;
  vatUsd: number;
  transferUsd: number;
  deliveryUsd: number;
  /** Breaking sealed cases to make up a part quantity */
  repackUsd: number;
  /**
   * How many seals that figure is for.
   *
   * Shown beside the money so the charge can be checked against the lines
   * rather than taken on trust — a repack total is the one figure on this
   * quote nobody can verify by looking at the wine.
   */
  repackCases: number;
  /** The licensed partner's cut of a mainland delivery */
  distributorMarginUsd: number;
  /** What C&C earns for handling it */
  ccMarginUsd: number;
  /** Duty, VAT, transfer and the distributor — everything but delivery and us */
  clearanceTotalUsd: number;
  /** C&C's margin, quoted to the member as a service fee */
  serviceFeeUsd: number;
  totalUsd: number;
}

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * Apply a rate card to a volume of wine
 *
 * Pure arithmetic, deliberately separated from the database so the rate editor
 * can show the operator what a card will actually charge before it is saved.
 *
 * The chain is the PCO engine's own (`calculatePCOChain`), so the release
 * quote, the order raised from it and The Bottle Store's breakdown are the
 * same figures (Sophie, 7 December 2026). Each step is charged on the running
 * total, not on the wine alone:
 *
 * 1. C&C margin = wine ÷ (1 − C&C%) − wine
 * 2. C&C transfer = per bottle
 * 3. C&C price to the distributor = wine + 1 + 2
 * 4. Duty = C&C price × duty%
 * 5. Distributor logistics = AED per bottle at the peg (plus any fixed fee)
 * 6. Distributor margin = (3 + 4 + 5) ÷ (1 − distributor%) − (3 + 4 + 5)
 * 7. VAT = (3 + 4 + 5 + 6) × VAT%
 *
 * The member pays everything above the wine, since they own it. Worked at full
 * precision; only the figures returned are rounded.
 *
 * A card with no distributor logistics (another distributor, or a home
 * delivery) charges its delivery call-out and per-case rate instead, after the
 * distributor's margin and before VAT. Repack, where any, sits there too.
 *
 * @param rate - The card being applied
 * @param volume - Bottles, cases and what the wine is worth
 * @returns Every line of the quote, with the two margins kept apart
 */
const priceFromRateCard = (
  rate: ReleaseRateCard,
  volume: ReleaseVolume,
): ReleasePricing => {
  const { bottles, cases, repackCases, goodsValueUsd } = volume;

  const logisticsAed = rate.distributorLogisticsAed ?? 0;

  const chain = calculatePCOChain(
    goodsValueUsd,
    {
      ccMarginPercent: rate.ccMarginPct,
      importDutyPercent: rate.dutyPct,
      transferCostPercent: 0,
      distributorMarginPercent: rate.distributorMarginPct,
      vatPercent: rate.vatPct,
      handlingPerBottleUsd: rate.transferPerBottle,
      distributorLogisticsPerBottleUsd:
        logisticsAed / USD_TO_AED + (rate.distributorPerBottle ?? 0),
    },
    bottles,
  );

  /*
    The Bottle Store's logistics replace the drive. Only a card without them
    charges the call-out and per-case rate.
  */
  const driveUsd =
    logisticsAed > 0
      ? 0
      : (bottles > 0 ? rate.deliveryFlat : 0) + cases * rate.deliveryPerCase;

  /*
    Breaking a case is real work — open, count, relabel, restack both halves —
    and the remainder is worth less broken than it was sealed.
  */
  const repackRaw = repackCases * rate.repackPerCase;

  // Outside the distributor's chain, so no margin on them; VAT still applies
  const extrasVat = (driveUsd + repackRaw) * (rate.vatPct / 100);
  const vatRaw = chain.vatAmount + extrasVat;

  const clearanceRaw =
    chain.importDutyAmount + vatRaw + chain.handlingAmount + chain.distributorMarginAmount;
  const deliveryRaw = chain.distributorLogisticsAmount + driveUsd;
  const totalRaw = chain.finalPriceUsd - goodsValueUsd + driveUsd + repackRaw + extrasVat;

  return {
    version: rate.version,
    goodsValueUsd: round(goodsValueUsd),
    dutyUsd: round(chain.importDutyAmount),
    vatUsd: round(vatRaw),
    transferUsd: round(chain.handlingAmount),
    deliveryUsd: round(deliveryRaw),
    repackUsd: round(repackRaw),
    repackCases,
    distributorMarginUsd: round(chain.distributorMarginAmount),
    ccMarginUsd: round(chain.ccMarginAmount),
    clearanceTotalUsd: round(clearanceRaw),
    serviceFeeUsd: round(chain.ccMarginAmount),
    totalUsd: round(totalRaw),
  };
};

export default priceFromRateCard;
