import tableReady from '@/app/_distribution/utils/tableReady';
import { client } from '@/database/client';
import logger from '@/utils/logger';

/**
 * Inbound shipment lines that were bought for someone, which the price lists
 * must not offer while they are in transit
 *
 * Read on its own, before the catalogue query, so the catalogue never joins a
 * table that may not exist yet: a failing join empties the whole list.
 * Returns nothing rather than failing.
 *
 * @returns Shipment item ids
 */
const getEarmarkedShipmentItemIds = async () => {
  try {
    if (!(await tableReady('buy_line_shipments'))) return [];
    const rows = await client<{ id: string }[]>`
      SELECT s.shipment_item_id AS id
      FROM buy_line_shipments s
      JOIN buy_allocations a ON a.id = s.allocation_id
      WHERE a.purpose <> 'stock' AND s.received_bottles < s.bottles
    `;
    return rows.map((row) => row.id);
  } catch (error) {
    logger.warn('Buying: earmarked inbound lines could not be read', { error });
    return [];
  }
};

export default getEarmarkedShipmentItemIds;
