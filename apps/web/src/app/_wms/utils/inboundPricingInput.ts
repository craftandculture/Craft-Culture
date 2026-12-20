import type { PricingManagerRowInput } from './pricePricingManagerRow';

/** One in-transit line as `inboundPricingSelect` returns it */
export interface InboundPricingRaw extends PricingManagerRowInput {
  /** Landed minus product cost on the shipment line, per bottle */
  allocatedFreight?: number | null;
}

/**
 * Turn an in-transit line into the row the Pricing Manager prices
 *
 * Its system logistics is the freight actually allocated to the shipment
 * line, and nothing else. What happens when there is none is decided by
 * `pricePricingManagerRow`'s one logistics rule, as for landed stock: a
 * per-line figure, else that freight, else $22.50 for C&C's own wine, else
 * nothing, and never anything for spirits or RTD.
 *
 * In-transit lines used to take a flat $20 estimate instead, whoever owned
 * them and whatever they were, so a partner's consignment or a case of gin
 * listed $20 a bottle dearer in transit than the day it landed.
 *
 * @example
 *   inboundPricingInput({ importPricePerBottle: 100, allocatedFreight: 14.2 });
 *   // { …, systemLogistics: 14.2 }
 *
 * @param raw - The line's selected inputs
 * @returns The row with its system logistics resolved
 */
const inboundPricingInput = <T extends InboundPricingRaw>(raw: T) => ({
  ...raw,
  systemLogistics:
    raw.allocatedFreight != null && Number(raw.allocatedFreight) > 0
      ? Number(raw.allocatedFreight)
      : 0,
});

export default inboundPricingInput;
