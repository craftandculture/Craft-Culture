import { sql } from 'drizzle-orm';

import { logisticsShipments } from '@/database/schema';

import { ownerReleasedAt } from './ownerPricingJoin';

/**
 * The first shipment the release gate applies to. Everything numbered below
 * this was already on the price lists and is deliberately left alone.
 */
export const FIRST_GATED_SHIPMENT = 'SHP-2026-0012';

/**
 * Whether an in-transit line has passed the release gate: its shipment is
 * from before the gate, or the wine is released for THIS line's owner
 *
 * The in-transit price list and the Pricing Manager's "On price list" chip
 * both ask this, so the chip cannot say a line is listed while the list
 * leaves it off. Needs `ownerPricingJoin(ready, 'inbound')` in the query.
 *
 * @returns A boolean SQL expression over one line
 */
const inboundPricingGate = () => sql`(
  ${logisticsShipments.shipmentNumber} < ${FIRST_GATED_SHIPMENT}
  OR ${ownerReleasedAt()} IS NOT NULL
)`;

export default inboundPricingGate;
