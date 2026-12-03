import { and, eq, notInArray } from 'drizzle-orm';

import db from '@/database/client';
import { logisticsShipments } from '@/database/schema';
import { staffAdminProcedure } from '@/lib/trpc/procedures';
import logger from '@/utils/logger';

import { CLOSED_SHIPMENT_STATUSES } from '../constants/closedShipmentStatuses';
import getUkMoves from '../data/getUkMoves';

/**
 * Every member's requests to bring UK wine to the UAE, for the team
 *
 * Itemised, with the shipment each accepted move travels on, and the open
 * inbound shipments one can be linked to instead of creating a new one.
 * Never throws: a missing table shows an empty queue.
 *
 * @example
 *   const { moves, shipments } = await trpcClient.cellar.admin.getUkMoves.query();
 */
const adminGetUkMoves = staffAdminProcedure.query(async () => {
  try {
    const [moves, shipments] = await Promise.all([
      getUkMoves(),
      db
        .select({
          id: logisticsShipments.id,
          shipmentNumber: logisticsShipments.shipmentNumber,
          name: logisticsShipments.name,
          status: logisticsShipments.status,
          originCountry: logisticsShipments.originCountry,
        })
        .from(logisticsShipments)
        /*
          Every inbound shipment a move can still join: the same rule the
          link itself enforces (putUkMoveOnShipment), so the list and the
          server agree. It used to stop at in transit, so a shipment made by
          hand and already at port (SHP-2026-0040) could never take the move
          it was carrying, and the member's tracker stayed on "Accepted".
        */
        .where(
          and(
            eq(logisticsShipments.type, 'inbound'),
            notInArray(logisticsShipments.status, [
              ...(CLOSED_SHIPMENT_STATUSES as (typeof logisticsShipments.status.enumValues)[number][]),
            ]),
          ),
        )
        .orderBy(logisticsShipments.shipmentNumber),
    ]);

    return { moves, shipments };
  } catch (error) {
    logger.error('Could not read UK moves', { error });
    return { moves: [], shipments: [] };
  }
});

export default adminGetUkMoves;
