/** The fields of a Pricing Manager product row that its prices are built from */
export interface PricingManagerRowInput {
  category?: string | null;
  importPricePerBottle?: number | null;
  costOverridePerBottle?: number | null;
  systemLogistics?: number | null;
  lineLogistics?: number | null;
  isCraftCulture?: number | null;
  transferPricePerBottle?: number | null;
  isZeroTransferOwner?: number | null;
  ownerInbondPct?: number | null;
  ownerPcPct?: number | null;
  /** In Bond margin typed on this row */
  b2bMarginPct?: number | null;
  /** PC margin typed on this row */
  pcMarginPct?: number | null;
  /** A spirit's old single "bespoke" margin, kept as its In Bond margin */
  sellMarginPct?: number | null;
  sellingPricePerBottle?: number | null;
  /**
   * This owner's PC price for this wine from the old per-owner table
   * (`wms_owner_pricing`), read so a price typed there before it was moved
   * onto the owner's pricing row is not lost
   */
  ownerPcPrice?: number | null;
}

/** The rates around the row: the selected owner's, or the toolbar defaults */
export interface PricingManagerRates {
  /** An owner is selected, so their rates apply to every row */
  ownerSelected: boolean;
  /** The selected owner's In Bond %, or the toolbar's */
  effInbondPct: number;
  /** The selected owner's PC %, or the toolbar's (null = none) */
  effPcPct: number | null;
  /** The toolbar In Bond % (used per row when no owner is selected) */
  inBondMarkupPct: number;
  /** The toolbar PC % (0 = none) */
  pcMarginPct: number;
  /**
   * The selected owner's stored PC price for this wine, if any. Rows now carry
   * their own (`ownerPcPrice` on the row); this is kept for older callers.
   */
  ownerPcPrice?: number | null;
}

/** Rounded to the cent, as every price is shown and sold */
export const roundPrice = (n: number) => Math.round(n * 100) / 100;

/**
 * A case price: the bottle price rounded to the cent, times the pack
 *
 * Rounding the bottle first means a case is always exactly the bottle price
 * on the same sheet times the bottles in it. Rounding after multiplying let
 * the two disagree by a cent or two on a 12-pack.
 *
 * @example
 *   casePrice(181.214, 6); // 1087.26 (181.21 × 6), not 1087.28
 */
export const casePrice = (bottle: number, pack: number) =>
  roundPrice(roundPrice(bottle) * Math.max(pack || 1, 1));

/** Spirits and RTD: one sell price, no logistics fallback, no PC on top */
export const isSpiritOrRtd = (category?: string | null) =>
  category === 'Spirits' || category === 'RTD';

/**
 * Logistics per bottle, the one rule for landed and in-transit stock alike
 *
 * A per-line figure wins. Otherwise the live freight on the stock's shipment,
 * else $22.50 for Craft & Culture's own wine (most of it flies and the
 * freight invoice lands late), else nothing. Spirits and RTD never take the
 * live freight or the fallback: their landed cost is quoted delivered, so
 * adding freight priced them twice.
 *
 * @example
 *   logisticsPerBottle({ category: 'Wine', isCraftCulture: 1 }); // 22.5
 *   logisticsPerBottle({ category: 'Spirits', systemLogistics: 14 }); // 0
 */
export const logisticsPerBottle = (row: {
  category?: string | null;
  lineLogistics?: number | null;
  systemLogistics?: number | null;
  isCraftCulture?: number | null;
}) => {
  if (row.lineLogistics != null) return row.lineLogistics;
  if (isSpiritOrRtd(row.category)) return 0;

  const live = row.systemLogistics ?? 0;
  if (live > 0) return live;

  const isCcWine =
    row.isCraftCulture === 1 && (row.category === 'Wine' || row.category == null);

  return isCcWine ? 22.5 : 0;
};

/**
 * A margin as a percentage of the selling price
 *
 * @example
 *   pricingMargin(80, 100); // 20
 */
export const pricingMargin = (cost: number | null, sell: number | null) => {
  if (!cost || !sell || cost <= 0 || sell <= 0) return null;
  return (1 - cost / sell) * 100;
};

/**
 * Every price the Pricing Manager shows for one row
 *
 * The table and the Excel export both read this, so they cannot disagree.
 * They did: the export rebuilt the prices itself and left out a margin typed
 * on the row, so Tignanello 2008 read $181.21 In Bond on screen and $150.69 in
 * the sheet.
 *
 * Landed = import + logistics + transfer + override, rounded to the cent.
 * In Bond = landed over (1 − In Bond %), rounded to the cent. PC = In Bond
 * over (1 − PC %). A margin typed on the row beats the owner's rate, which
 * beats the toolbar. An active PC % beats a stored owner price, which beats
 * the stored selling price.
 *
 * Spirits and RTD have one sell price: landed over (1 − margin), with no PC
 * stacked on top, so their PC price is their In Bond price.
 *
 * Landed and In Bond are rounded before they are divided again, so the
 * screen, the export, Apply Margin and the price list all reach the same
 * cent from the same inputs.
 *
 * @example
 *   const row = pricePricingManagerRow(product, rates);
 *   row.inBond; // 181.21
 */
const pricePricingManagerRow = (row: PricingManagerRowInput, rates: PricingManagerRates) => {
  const importPrice = row.importPricePerBottle ?? null;
  const costOverride = row.costOverridePerBottle ?? null;

  const logistics = logisticsPerBottle(row);
  // Cru Wine / Crurated default to $0 transfer; everyone else $2.50
  const transfer = row.transferPricePerBottle ?? (row.isZeroTransferOwner === 1 ? 0 : 2.5);

  const spirit = isSpiritOrRtd(row.category);
  const lineInbondPct = row.b2bMarginPct ?? (spirit ? (row.sellMarginPct ?? null) : null);
  const inbondPct =
    lineInbondPct ??
    (rates.ownerSelected ? rates.effInbondPct : (row.ownerInbondPct ?? rates.inBondMarkupPct));
  const inbondDivisor = inbondPct < 100 ? 1 - inbondPct / 100 : null;
  const pcPct = spirit
    ? null
    : (row.pcMarginPct ??
      (rates.ownerSelected
        ? rates.effPcPct
        : (row.ownerPcPct ?? (rates.pcMarginPct > 0 ? rates.pcMarginPct : null))));
  const pcDivisor = pcPct != null && pcPct < 100 ? 1 - pcPct / 100 : null;

  const hasCost = (importPrice != null && importPrice > 0) || costOverride != null;
  const landed = hasCost
    ? roundPrice((importPrice ?? 0) + logistics + transfer + (costOverride ?? 0))
    : null;
  const inBond = landed != null && inbondDivisor ? roundPrice(landed / inbondDivisor) : null;

  const ownerPrice =
    rates.ownerSelected && rates.ownerPcPrice != null && rates.ownerPcPrice > 0
      ? rates.ownerPcPrice
      : row.ownerPcPrice != null && row.ownerPcPrice > 0
        ? row.ownerPcPrice
        : null;
  const storedOwnerPrice = spirit ? null : ownerPrice;
  const computedPc =
    inBond == null || inBond <= 0
      ? null
      : spirit
        ? inBond
        : pcDivisor != null
          ? roundPrice(inBond / pcDivisor)
          : null;
  const sellPrice =
    computedPc != null ? computedPc : (storedOwnerPrice ?? row.sellingPricePerBottle ?? null);

  return {
    logistics,
    transfer,
    landed,
    inbondPct,
    pcPct,
    inBond,
    computedPc,
    storedOwnerPrice,
    sellPrice,
    /** PC price against In Bond */
    pcMargin: pricingMargin(inBond, sellPrice),
    /** In Bond against landed cost */
    inbondMargin: pricingMargin(landed, inBond),
    /**
     * A stored PC price (not one worked out from a margin) that has fallen
     * under today's In Bond price: the cost moved after it was typed, and a
     * private client would now pay less than the trade.
     */
    pcBelowInBond:
      computedPc == null &&
      sellPrice != null &&
      sellPrice > 0 &&
      inBond != null &&
      sellPrice < inBond,
  };
};

export default pricePricingManagerRow;
