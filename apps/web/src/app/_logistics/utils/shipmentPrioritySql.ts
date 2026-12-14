import { sql } from 'drizzle-orm';

import { logisticsShipments } from '@/database/schema';

import { noNewsWhere } from './noNews';
import { shipmentDueWhere } from './shipmentDue';
import type { ShipmentPriorityGroup } from './shipmentPriorityGroups';

/**
 * Which priority group a shipment is in, and its order, as SQL
 *
 * Built from the same late, due-this-week and no-news rules as the tiles, so a
 * shipment the Late tile counts is always under "Needs you now". Drafts keep
 * their own group even when quiet: nothing is booked yet to chase.
 *
 * @example
 *   const { group, rank } = shipmentPrioritySql();
 *   db.select({ group }).from(logisticsShipments).orderBy(rank);
 *
 * @param now - The moment to judge by
 * @returns The group key and its rank (0 = most urgent)
 */
const shipmentPrioritySql = (now = new Date()) => {
  const status = logisticsShipments.status;
  const groupCase = sql`CASE
    WHEN ${status} = 'cancelled' THEN 'cancelled'
    WHEN ${status} IN ('delivered', 'dispatched') THEN 'done'
    WHEN ${status} = 'draft' THEN 'draft'
    WHEN (${shipmentDueWhere('late', now)}) OR (${noNewsWhere(now)}) THEN 'now'
    WHEN (${shipmentDueWhere('ships_7d', now)}) OR (${shipmentDueWhere('arrives_7d', now)}) THEN 'week'
    WHEN ${status} IN ('at_warehouse', 'partially_received') THEN 'warehouse'
    ELSE 'way'
  END`;

  return {
    group: sql<ShipmentPriorityGroup>`${groupCase}`,
    rank: sql`CASE ${groupCase}
      WHEN 'now' THEN 0 WHEN 'week' THEN 1 WHEN 'way' THEN 2 WHEN 'warehouse' THEN 3
      WHEN 'draft' THEN 4 WHEN 'done' THEN 5 ELSE 6 END`,
  };
};

export default shipmentPrioritySql;
