import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';

import INBOUND_SHIPMENT_STATUSES from './inboundShipmentStatuses';
import lwinPakKey from './lwinPakKey';

/**
 * Whether an in-transit line's owner may read the wine's SHARED pricing row
 *
 * `wms_product_pricing` is one row per wine with no owner on it. It belongs
 * to a single owner only when nobody else holds the wine. A partner with no
 * pricing row of their own read it anyway, so Crurated's consignment of a
 * wine C&C also held took C&C's typed import, override, margins and release.
 *
 * True when no other owner holds the wine on our shelves or on another
 * in-transit line: then the shared row can only be this owner's. Otherwise
 * the line prices from its own shipment figures and its owner's rates, and
 * is not released by someone else's release.
 *
 * @param owner - The line's owner (see inboundLineOwner)
 * @param key - The line's pack-agnostic key (see inboundLineKey)
 * @returns A boolean SQL expression
 */
const inboundSharedRowIsOwn = (owner: SQL, key: SQL) => sql`(
  NOT EXISTS (
    SELECT 1 FROM wms_stock hs
     WHERE hs.quantity_cases > 0
       AND ${lwinPakKey(sql`hs.lwin18`)} = ${key}
       AND hs.owner_id IS DISTINCT FROM ${owner}
  )
  AND NOT EXISTS (
    SELECT 1 FROM logistics_shipment_items hi
      JOIN logistics_shipments hsh ON hsh.id = hi.shipment_id
     WHERE hsh.type = 'inbound'
       AND hsh.status::text IN (${sql.join(
         INBOUND_SHIPMENT_STATUSES.map((status) => sql`${status}`),
         sql`, `,
       )})
       AND ${lwinPakKey(sql`COALESCE(hi.lwin, hi.product_name)`)} = ${key}
       AND COALESCE(hi.override_owner_id, hsh.partner_id) IS DISTINCT FROM ${owner}
  )
)`;

export default inboundSharedRowIsOwn;
