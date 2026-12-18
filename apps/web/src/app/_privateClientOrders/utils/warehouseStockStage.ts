/**
 * Which PCO stock status a warehouse step puts a line at, and whether it moves
 *
 * The warehouse and the PCO's Stock panel used to be unconnected: the floor
 * picked and dispatched SO-00346, and PCO-2026-00151 still read "Confirmed"
 * until someone set each line by hand (Kevin, 18 Dec 2026). Now a completed
 * pick list marks the lines Packed, a dispatch marks them To Distributor, and
 * a dispatch batch marked delivered marks them At Distributor. Delivered to
 * the client is only ever the distributor's to set.
 *
 * Forward only: a line already further on (at the distributor, delivered) is
 * never pulled back by a late pick-list completion.
 */

export type WarehouseStage = 'packed' | 'dispatched' | 'arrived';

export const STOCK_STATUS_ORDER = [
  'pending',
  'confirmed',
  'in_transit_to_cc',
  'at_cc_bonded',
  'at_cc_ready_for_dispatch',
  'in_transit_to_distributor',
  'at_distributor',
  'delivered',
] as const;

export type PcoStockStatus = (typeof STOCK_STATUS_ORDER)[number];

export const STOCK_STATUS_FOR_STAGE: Record<WarehouseStage, PcoStockStatus> = {
  packed: 'at_cc_ready_for_dispatch',
  dispatched: 'in_transit_to_distributor',
  // A dispatch batch marked delivered: it reached the distributor, not the client
  arrived: 'at_distributor',
};

/**
 * Whether a line at `current` should move to the stage's status
 *
 * @example
 *   advancesTo('confirmed', 'packed'); // true
 *   advancesTo('at_distributor', 'packed'); // false
 */
export const advancesTo = (current: string | null | undefined, stage: WarehouseStage) => {
  const target = STOCK_STATUS_ORDER.indexOf(STOCK_STATUS_FOR_STAGE[stage]);
  const at = STOCK_STATUS_ORDER.indexOf((current ?? 'pending') as PcoStockStatus);
  return at < target;
};

/** The PCO number a Zoho order's free-text reference quotes, if any */
export const pcoNumberInReference = (reference: string | null | undefined) =>
  reference?.match(/PCO-\d{4}-\d+/i)?.[0]?.toUpperCase() ?? null;
