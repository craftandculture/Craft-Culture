import { commissionPctFor } from '@/app/_consignment/constants/commissionRates';

import pricePricingManagerRow from './pricePricingManagerRow';
import type { PricingManagerRowInput } from './pricePricingManagerRow';
import PRICE_LIST_RATES from '../constants/priceListRates';

/**
 * The commission a mandate's floor is grossed up at
 *
 * The mandate's own agreed rate where it has one (`commissionPctOverride`),
 * otherwise the higher of the two house rates: the rate depends on who buys,
 * which a list cannot know. Capped below 100% so the gross-up stays finite.
 *
 * @example
 *   mandateFloorCommissionPct(null); // 5
 *   mandateFloorCommissionPct(10); // 10
 */
export const mandateFloorCommissionPct = (overridePct?: number | null) =>
  Math.min(
    99,
    Math.max(
      commissionPctFor('trade', overridePct),
      commissionPctFor('collector', overridePct),
    ),
  );

/**
 * The lowest per-bottle price that still pays the member their ask
 *
 * The ask ÷ (1 − commission): a margin on the price, never a mark-up on the
 * ask. At the agreed rate, so a mandate agreed at 10% is floored at
 * ask ÷ 0.9, not ask ÷ 0.95, which left C&C 5% short on every such sale.
 *
 * @example
 *   mandateFloorPerBottle(95); // 100 (5% house rate)
 *   mandateFloorPerBottle(90, 10); // 100
 */
export const mandateFloorPerBottle = (
  ask: number,
  overridePct?: number | null,
) => (ask > 0 ? ask / (1 - mandateFloorCommissionPct(overridePct) / 100) : 0);

/**
 * The per-bottle In Bond (B2B) and Private Client prices a price list carries
 * for one line
 *
 * Each holder of the line is priced exactly as the Pricing Manager prices
 * their row — the same function, the same inputs, the default rates. Inputs
 * are never mixed across holders: one owner's import with another's margin
 * produced a price neither of them had.
 *
 * One line per wine is kept deliberately: splitting it per owner would list
 * the same wine twice at two prices, let a buyer infer whose parcels are
 * whose, and break the LPO matcher, which keys on lwin18 alone.
 *
 * Without `bottles` the line takes the highest holder's price. With them (one
 * count per holder, as the catalogue passes) it takes the average of the
 * holders' prices weighted by the bottles each puts on the list: the highest
 * alone listed Alain's Clos des Goisses at Ihab's $589.37 against Alain's own
 * $325.44 (Sophie, 9 Dec 2026). The average is never below any holder's
 * landed cost, so no parcel that ships sells under what it cost.
 *
 * A member's live mandate ask is a floor, not a replacement, grossed up at the
 * mandate's agreed commission where it has one, else the HIGHER of the two
 * house rates on both lists: the rate depends on who buys, not which list
 * they bought from, so the floor covers the worst case and the member always
 * receives their ask. The catalogue passes the floor already worked out per
 * mandate (`mandateFloor`), since two mandates on one wine can carry
 * different rates; a bare ask is grossed up at the house rate.
 *
 * @example
 *   priceListPrice([ownerA, ownerB], 0); // { ibPerBottle: 181.21, pcPerBottle: 0 }
 *   priceListPrice([ownerA, ownerB], 0, [1, 3]); // bottle-weighted average
 *
 * @param holders - One Pricing Manager row input per owner holding the line
 * @param mandateAsk - The highest live mandate ask per bottle, if any
 * @param bottles - Bottles each holder lists, in the order of `holders`
 * @param mandateFloor - The highest floor across the live mandates, each at
 *   its own agreed commission (see mandateFloorPerBottle); beats `mandateAsk`
 * @returns Unrounded per-bottle In Bond and Private Client prices (0 = none)
 */
const priceListPrice = (
  holders: PricingManagerRowInput[],
  mandateAsk?: number | string | null,
  bottles?: number[],
  mandateFloor?: number | string | null,
) => {
  let ib = 0;
  let pc = 0;
  let landed = 0;
  let ibSum = 0;
  let ibWeight = 0;
  let pcSum = 0;
  let pcWeight = 0;

  holders.forEach((holder, i) => {
    const priced = pricePricingManagerRow(holder, PRICE_LIST_RATES);
    const weight = Math.max(bottles?.[i] ?? 0, 0);

    ib = Math.max(ib, priced.inBond ?? 0);
    pc = Math.max(pc, priced.sellPrice ?? 0);

    // An unpriced holder has no price to average in
    if (priced.inBond) {
      landed = Math.max(landed, priced.landed ?? 0);
      ibSum += priced.inBond * weight;
      ibWeight += weight;
    }
    if (priced.sellPrice) {
      pcSum += priced.sellPrice * weight;
      pcWeight += weight;
    }
  });

  if (bottles && holders.length > 1) {
    if (ibWeight > 0) ib = Math.max(ibSum / ibWeight, landed);
    if (pcWeight > 0) pc = Math.max(pcSum / pcWeight, landed);
  }

  const ask = mandateAsk ? Number(mandateAsk) : 0;
  const givenFloor = Number(mandateFloor) || 0;
  const floor = givenFloor > 0 ? givenFloor : mandateFloorPerBottle(ask);

  return {
    ibPerBottle: Math.max(ib, floor),
    pcPerBottle: Math.max(pc, floor),
  };
};

export default priceListPrice;
