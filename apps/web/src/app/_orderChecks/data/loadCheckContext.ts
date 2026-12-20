import { and, eq, gt, inArray, or, sql } from 'drizzle-orm';

import resolveTradePrices from '@/app/_privateClientOrders/utils/resolveTradePrices';
import getCollectorStockHolds from '@/app/_wms/data/getCollectorStockHolds';
import INBOUND_SHIPMENT_STATUSES from '@/app/_wms/utils/inboundShipmentStatuses';
import lwinPakKey, { lwinPakKeyOf } from '@/app/_wms/utils/lwinPakKey';
import normalizeLwin18 from '@/app/_wms/utils/normalizeLwin18';
import db from '@/database/client';
import { logisticsShipmentItems, logisticsShipments, wmsStock } from '@/database/schema';

/** Bottles by wine (lwinPakKey), then by owner */
type ByOwner = Map<string, Map<string, number>>;

const addTo = (map: ByOwner, key: string, ownerId: string, bottles: number) => {
  const owners = map.get(key) ?? new Map<string, number>();
  owners.set(ownerId, (owners.get(ownerId) ?? 0) + bottles);
  map.set(key, owners);
};

/** Whose stock an order may take, where it names an owner */
export interface CheckOwner {
  ownerId: string;
  /** A member's own delivery: their held wine is theirs to take */
  ownDelivery: boolean;
}

/**
 * What every check reads against: the in-bond price list and the wine we hold
 *
 * The price list is the one already published to trade clients (and used to
 * flag below-trade lines when a PCO becomes a sales order), per bottle and
 * keyed without the pack, so a 3-pack line is checked against 6-pack stock.
 *
 * Stock is kept three ways. `stockBottles` (on hand plus on the water, wine
 * we may sell) is the old, rough count. `free` and `held` are landed bottles
 * not reserved for another order, by wine and owner: free is what any order
 * may take, held is wine kept for its owner (getCollectorStockHolds), which
 * only that owner's own delivery may take. `inbound` is on the water: shown
 * as arriving, never counted as stock. freeBottlesFor turns these into the
 * bottles one order may take now.
 *
 * @returns Maps keyed by lwinPakKey (wine-vintage-size)
 */
const loadCheckContext = async () => {
  const [prices, onHand, inbound, available] = await Promise.all([
    resolveTradePrices(),
    db
      .select({
        key: sql<string>`${lwinPakKey(wmsStock.lwin18)}`,
        bottles: sql<number>`sum(${wmsStock.quantityCases} * coalesce(${wmsStock.caseConfig}, 1) + ${wmsStock.openBottles})::int`,
      })
      .from(wmsStock)
      // Only wine we may sell: a client's held cases are not stock for a trade order
      .where(eq(wmsStock.notForSale, false))
      .groupBy(sql`1`),
    db
      .select({
        lwin: logisticsShipmentItems.lwin,
        bottles: sql<number>`sum(coalesce(nullif(${logisticsShipmentItems.totalBottles}, 0), coalesce(${logisticsShipmentItems.cases}, 0) * coalesce(${logisticsShipmentItems.bottlesPerCase}, 12)))::int`,
      })
      .from(logisticsShipmentItems)
      .innerJoin(logisticsShipments, eq(logisticsShipments.id, logisticsShipmentItems.shipmentId))
      .where(
        and(
          inArray(logisticsShipments.status, [...INBOUND_SHIPMENT_STATUSES]),
          sql`COALESCE(${logisticsShipmentItems.notForSale}, ${logisticsShipments.notForSale}, false) = false`,
        ),
      )
      .groupBy(logisticsShipmentItems.lwin),
    /*
      Landed and not reserved: available cases (quantity less what orders
      already hold) plus loose bottles, row by row so holds can be judged.
    */
    db
      .select({
        id: wmsStock.id,
        ownerId: wmsStock.ownerId,
        lwin18: wmsStock.lwin18,
        notForSale: wmsStock.notForSale,
        pickOnly: wmsStock.pickOnly,
        key: sql<string>`${lwinPakKey(wmsStock.lwin18)}`,
        bottles: sql<number>`(${wmsStock.availableCases} * coalesce(${wmsStock.caseConfig}, 1) + coalesce(${wmsStock.openBottles}, 0))::int`,
      })
      .from(wmsStock)
      .where(or(gt(wmsStock.availableCases, 0), gt(wmsStock.openBottles, 0))),
  ]);

  const listPerBottle = new Map([...prices].map(([key, p]) => [key, p.perBottle]));
  const stockBottles = new Map<string, number>();
  for (const row of onHand) {
    if (row.bottles > 0) stockBottles.set(row.key, row.bottles);
  }

  const inboundBottles = new Map<string, number>();
  for (const row of inbound) {
    if (!row.lwin || !(row.bottles > 0)) continue;
    const key = lwinPakKeyOf(normalizeLwin18(row.lwin));
    stockBottles.set(key, (stockBottles.get(key) ?? 0) + row.bottles);
    inboundBottles.set(key, (inboundBottles.get(key) ?? 0) + row.bottles);
  }

  // Wine held for its owner is not free, whatever its availability
  const holds = await getCollectorStockHolds(available.filter((row) => row.notForSale));
  const free: ByOwner = new Map();
  const held: ByOwner = new Map();
  for (const row of available) {
    if (!(row.bottles > 0)) continue;
    const owner = row.ownerId ?? '';
    if (row.notForSale && holds.isHeld(row)) addTo(held, row.key, owner, row.bottles);
    else addTo(free, row.key, owner, row.bottles);
  }

  return { listPerBottle, stockBottles, inboundBottles, free, held };
};

export type LoadedCheckContext = Awaited<ReturnType<typeof loadCheckContext>>;

/**
 * The bottles one order may take now, by wine
 *
 * An order that names its owner (a consignment, a member's own delivery) may
 * take only that owner's wine; a member's own delivery may also take their
 * held wine. Any other order may take every owner's free wine.
 *
 * @example
 *   const freeBottles = freeBottlesFor(context, { ownerId, ownDelivery: false });
 *
 * @param context - From loadCheckContext
 * @param owner - The order's owner, or null when it names none
 * @returns lwinPakKey → bottles
 */
export const freeBottlesFor = (
  context: Pick<LoadedCheckContext, 'free' | 'held'>,
  owner: CheckOwner | null,
) => {
  const result = new Map<string, number>();
  const sum = (map: ByOwner, onlyOwner: string | null) => {
    for (const [key, owners] of map) {
      for (const [ownerId, bottles] of owners) {
        if (onlyOwner !== null && ownerId !== onlyOwner) continue;
        result.set(key, (result.get(key) ?? 0) + bottles);
      }
    }
  };

  sum(context.free, owner?.ownerId ?? null);
  if (owner?.ownDelivery) sum(context.held, owner.ownerId);

  return result;
};

export default loadCheckContext;
