import { sql } from 'drizzle-orm';

import { logisticsShipmentItems, logisticsShipments } from '@/database/schema';

/**
 * Who owns an in-transit line: the line's own owner where one is set, else
 * the shipment's partner
 *
 * A consolidated shipment can carry several owners' wine, so a line may name
 * its owner (`override_owner_id`). Pricing read the shipment's partner alone,
 * so such a line took the partner's rates, pricing row and release instead of
 * its real owner's. Every in-transit pricing read and filter goes through
 * this.
 *
 * Needs `logistics_shipment_items` joined to `logistics_shipments`.
 *
 * @returns SQL for the owner's partner id
 */
const inboundLineOwner = () =>
  sql`COALESCE(${logisticsShipmentItems.overrideOwnerId}, ${logisticsShipments.partnerId})`;

export default inboundLineOwner;
