import { client } from '@/database/client';

const ORDER = ['pending', 'confirmed', 'in_transit_to_cc', 'at_cc_bonded'] as const;

/**
 * Move a PCO line's stock status forward as its bought wine moves
 *
 * Bought → confirmed, on a shipment → in transit to C&C, received → at C&C
 * bonded. Never moves a line backwards, and never touches a line already past
 * these stages (ready for dispatch, with the distributor, delivered).
 *
 * @param pcoItemId - The PCO item
 * @param to - The stage the wine has reached
 * @param detail - Expected date and a note for the order page
 */
const advancePcoItem = async (
  pcoItemId: string,
  to: (typeof ORDER)[number],
  detail: { expectedAt?: string | null; note?: string } = {},
) => {
  const earlier = ORDER.slice(0, ORDER.indexOf(to));
  if (earlier.length === 0) return;

  await client`
    UPDATE private_client_order_items
    SET stock_status = ${to},
        stock_confirmed_at = COALESCE(stock_confirmed_at, now()),
        stock_expected_at = COALESCE(${detail.expectedAt ?? null}::timestamp, stock_expected_at),
        stock_notes = COALESCE(${detail.note ?? null}, stock_notes),
        updated_at = now()
    WHERE id = ${pcoItemId} AND stock_status = ANY(${[...earlier]}::text[]::order_item_stock_status[])
  `;
};

export default advancePcoItem;
