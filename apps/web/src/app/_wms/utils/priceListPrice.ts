import { COMMISSION_RATES } from '@/app/_consignment/constants/commissionRates';

import pricePricingManagerRow from './pricePricingManagerRow';
import type { PricingManagerRowInput } from './pricePricingManagerRow';
import PRICE_LIST_RATES from '../constants/priceListRates';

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
 * HIGHER of the two commission rates on both lists: the rate depends on who
 * buys, not which list they bought from, so the floor covers the worst case
 * and the member always receives their ask.
 *
 * @example
 *   priceListPrice([ownerA, ownerB], 0); // { ibPerBottle: 181.21, pcPerBottle: 0 }
 *   priceListPrice([ownerA, ownerB], 0, [1, 3]); // bottle-weighted average
 *
 * @param holders - One Pricing Manager row input per owner holding the line
 * @param mandateAsk - The highest live mandate ask per bottle, if any
 * @param bottles - Bottles each holder lists, in the order of `holders`
 * @returns Unrounded per-bottle In Bond and Private Client prices (0 = none)
 */
const priceListPrice = (
  holders: PricingManagerRowInput[],
  mandateAsk?: number | string | null,
  bottles?: number[],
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
  const floor =
    ask > 0
      ? ask /
        (1 -
          Math.max(COMMISSION_RATES.trade, COMMISSION_RATES.collector) / 100)
      : 0;

  return {
    ibPerBottle: Math.max(ib, floor),
    pcPerBottle: Math.max(pc, floor),
  };
};

export default priceListPrice;
