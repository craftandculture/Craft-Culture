import { and, eq, gt, inArray, isNull, like, ne, or, sql } from 'drizzle-orm';

import getReleaseOwnerForZohoOrder from '@/app/_cellar/data/getReleaseOwnerForZohoOrder';
import { wmsStock, wmsStockReservations, zohoSalesOrderItems, zohoSalesOrders } from '@/database/schema';

import inOurWarehouse from './inOurWarehouse';
import lwinPackAgnosticPattern from './lwinPackAgnosticPattern';
import normalizeLwin18 from './normalizeLwin18';
import { spareHeldBottles } from './planSharedHold';
import rankStockByPack from './rankStockByPack';
import { readOrderedPackOrNull } from './readOrderedPack';
import releaseLineHolds from './releaseLineHolds';
import getOrderStockOwner from '../data/getOrderStockOwner';
import getPickOnlyClaims from '../data/getPickOnlyClaims';

export interface HoldShort {
  orderItemId: string;
  name: string;
  /** Bottles the line needs that could not be held */
  bottlesShort: number;
}

export interface HoldLine {
  /** The order line the hold is recorded against */
  id: string;
  sku: string | null;
  lwin18?: string | null;
  name: string;
  description: string | null;
  quantity: number;
  unit: string | null;
}

/**
 * Hold stock for a set of order lines that are not already held
 *
 * The rules every hold follows — a confirmed sales order's lines, or a draft
 * order's while the client finishes it (orderType 'zoho_draft'). Lines that
 * already hold something are left alone, so it is safe to run again.
 *
 * @param params.orderType - What kind of order the holds belong to
 * @param params.orderId - The order row the holds are recorded against
 * @param params.lines - Its lines; each `id` is what a hold points at
 */
export const holdLines = async ({
  db: outerDb,
  orderType,
  orderId,
  orderNumber,
  lines,
  ownerId,
  releaseOwnerId,
}: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any;
  orderType: 'zoho' | 'zoho_draft';
  orderId: string;
  orderNumber: string;
  lines: HoldLine[];
  /** The owner the order names (CONSIGNMENT_*): only their rows are held */
  ownerId?: string | null;
  /**
   * The member whose cellar release this is: only their rows are held, and
   * their wine held back from sale is theirs to take
   */
  releaseOwnerId?: string | null;
}) => {
  if (!lines.length) return { held: 0, short: [] as HoldShort[] };

  let held = 0;
  const short: HoldShort[] = [];

  for (const line of lines) {
    if (!(line.quantity > 0)) continue;

    const code = normalizeLwin18(line.lwin18 ?? line.sku ?? '');
    const pattern = lwinPackAgnosticPattern(code);
    if (!pattern) continue;

    /*
      Each line is held in its own transaction, under a lock on the line
      (audit F5 / H2). The cron, the Sync Orders button, a pick-list resync
      and a draft refresh can all reach the same line at once: each read
      "not held yet" and each took cases, so the wine was held twice. And
      because the stock update and the reservation insert were two separate
      statements, a run killed between them left cases off "available" with
      no hold to give them back. Now the "already held?" check, the stock
      update and the reservation commit or fail together, one run at a time
      per line. The lock is per line rather than per order so stock rows are
      only locked for one wine at a time: holding them for a whole order
      would let two orders with the same wines in a different order deadlock.
    */
    const lineResult: { held: number; bottlesLeft: number } = await outerDb.transaction(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      async (db: any) => {
        await db.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`hold-line:${line.id}`}))`);

        // Re-checked under the lock: whoever got here first has held it
        const [alreadyHeld] = await db
          .select({ id: wmsStockReservations.id })
          .from(wmsStockReservations)
          .where(and(eq(wmsStockReservations.orderItemId, line.id), eq(wmsStockReservations.status, 'active')))
          .limit(1);
        if (alreadyHeld) return { held: 0, bottlesLeft: 0 };

        let lineHeld = 0;

        const statedPack = readOrderedPackOrNull(line.sku, line.description);
        /*
          A "1x75cl" line is one bottle whatever its unit says. City Drinks' PCO
          lines come as Cases of 1x75cl, and each held a whole 6-pack, so the next
          bottle order of that wine could not be picked (Dec 2026).
        */
        const isBottleUnit = /^bottle/i.test((line.unit ?? '').trim()) || statedPack === 1;

        const found: {
          id: string;
          lwin18: string;
          ownerId: string | null;
          productName: string;
          caseConfig: number | null;
          availableCases: number;
          pickOnly: boolean;
          storageMethod: string | null;
          locationLevel: string | null;
        }[] = await db
          .select({
            id: wmsStock.id,
            lwin18: wmsStock.lwin18,
            ownerId: wmsStock.ownerId,
            productName: wmsStock.productName,
            caseConfig: wmsStock.caseConfig,
            availableCases: wmsStock.availableCases,
            pickOnly: wmsStock.pickOnly,
            // Shelf before pallet, lowest level first: see rankStockByPack
            storageMethod: sql<string | null>`(
              SELECT storage_method::text FROM wms_locations WHERE wms_locations.id = ${wmsStock.locationId}
            )`,
            locationLevel: sql<string | null>`(
              SELECT level FROM wms_locations WHERE wms_locations.id = ${wmsStock.locationId}
            )`,
          })
          .from(wmsStock)
          .where(
            and(
              like(wmsStock.lwin18, pattern),
              gt(wmsStock.availableCases, 0),
              /*
                A release is the member's own wine, which is held back from sale
                for them: skipping not-for-sale rows left Ahmed's release orders
                with nothing to hold (Dec 2026).
              */
              ...(releaseOwnerId
                ? [eq(wmsStock.ownerId, releaseOwnerId)]
                : /*
                    Reserved-for-orders rows are fetched for every order, and
                    filtered below by who they were bought for.
                  */
                  [or(eq(wmsStock.notForSale, false), eq(wmsStock.pickOnly, true))]),
              inOurWarehouse(),
              // Short on the named owner's wine is short, not a reason to take someone else's
              ...(ownerId ? [eq(wmsStock.ownerId, ownerId)] : []),
            ),
          )
          // Locked in a fixed order, so two lines of the same wine never deadlock
          .orderBy(wmsStock.id)
          .for('update');

        /*
          Stock reserved for orders (pick_only), audit F1. Rows Buying traced to
          the order they were bought for go to that order only, and first. Rows
          not traced to any order keep the 15 Dec rule: an order naming the
          owner may hold them, an unnamed trade order never takes them silently.
          A release (releaseOwnerId) holds the member's own rows as before.
        */
        const claims = releaseOwnerId
          ? null
          : await getPickOnlyClaims({
              stockIds: found.filter((row) => row.pickOnly).map((row) => row.id),
              orderIds: [orderId],
            });
        const pickOnlyRank = (row: (typeof found)[number]) =>
          !claims || !row.pickOnly ? 1 : claims.claimOf(row.id) === 'this_order' ? 0 : 2;
        const candidates = found.filter((row) => {
          if (!claims || !row.pickOnly) return true;
          const claim = claims.claimOf(row.id);
          return claim === 'this_order' || (claim === 'unclaimed' && !!ownerId);
        });

        const packOf = (caseConfig: number | null) =>
          caseConfig && caseConfig > 0 ? caseConfig : (statedPack ?? 1);

        /*
          Bottles the line needs. A Cases line with no stated pack means the pack
          the stock is held in (see release-to-pick), so it is settled against the
          first bay, the best pack fit. The sort is stable, so stock bought for
          this order goes first without disturbing the pack ranking.
        */
        const ranked = rankStockByPack(candidates, statedPack ?? 1).sort(
          (a, b) => pickOnlyRank(a) - pickOnlyRank(b),
        );
        const firstPack = packOf(ranked[0]?.caseConfig ?? null);
        const orderedPack = isBottleUnit ? 1 : (statedPack ?? firstPack);
        let bottlesLeft = isBottleUnit ? line.quantity : line.quantity * orderedPack;

        /*
          A by-the-bottle line first shares a case already held for another
          bottle order of the same wine, and holds no case of its own for those
          bottles. Only on rows whose pack is known. The stock row is locked
          above, so two bottle orders cannot share the same spare bottles.
        */
        if (isBottleUnit) {
          for (const stock of ranked) {
            if (bottlesLeft <= 0) break;
            if (!(stock.caseConfig && stock.caseConfig > 0)) continue;

            const active: { quantityCases: number; quantityBottles: number | null }[] = await db
              .select({
                quantityCases: wmsStockReservations.quantityCases,
                quantityBottles: wmsStockReservations.quantityBottles,
              })
              .from(wmsStockReservations)
              .where(and(eq(wmsStockReservations.stockId, stock.id), eq(wmsStockReservations.status, 'active')));
            const share = Math.min(spareHeldBottles(active, stock.caseConfig), bottlesLeft);
            if (share <= 0) continue;

            await db.insert(wmsStockReservations).values({
              stockId: stock.id,
              ownerId: stock.ownerId,
              orderType,
              orderId,
              orderItemId: line.id,
              orderNumber,
              lwin18: stock.lwin18,
              productName: stock.productName,
              quantityCases: 0,
              quantityBottles: share,
              status: 'active',
            });

            bottlesLeft -= share;
          }
        }

        for (const stock of ranked) {
          if (bottlesLeft <= 0) break;

          const pack = packOf(stock.caseConfig);
          const cases = Math.min(Math.ceil(bottlesLeft / pack), stock.availableCases);
          if (cases <= 0) continue;

          // Guarded, so two orders holding at once cannot take the same case
          const [updated] = await db
            .update(wmsStock)
            .set({
              reservedCases: sql`${wmsStock.reservedCases} + ${cases}`,
              availableCases: sql`${wmsStock.availableCases} - ${cases}`,
              updatedAt: new Date(),
            })
            .where(and(eq(wmsStock.id, stock.id), sql`${wmsStock.availableCases} >= ${cases}`))
            .returning({ id: wmsStock.id });

          if (!updated) continue;

          await db.insert(wmsStockReservations).values({
            stockId: stock.id,
            ownerId: stock.ownerId,
            orderType,
            orderId,
            orderItemId: line.id,
            orderNumber,
            lwin18: stock.lwin18,
            productName: stock.productName,
            quantityCases: cases,
            // What the line uses of those cases; the rest can be shared
            quantityBottles: isBottleUnit ? Math.min(bottlesLeft, cases * pack) : null,
            status: 'active',
          });

          lineHeld += cases;
          bottlesLeft -= cases * pack;
        }

        return { held: lineHeld, bottlesLeft };
      },
    );

    held += lineResult.held;
    if (lineResult.bottlesLeft > 0) {
      short.push({ orderItemId: line.id, name: line.name, bottlesShort: lineResult.bottlesLeft });
    }
  }

  return { held, short };
};

/**
 * Move an order's holds off rows that are not the named owner's
 *
 * Lines held before the owner was read (or held from the wrong owner by an
 * older build) keep pointing at somebody else's cases: the pick goes where the
 * hold is. Each such line's holds are released and the line held again from
 * the owner's own rows. Only lines with an active hold are touched, so a line
 * already picked is never held a second time.
 *
 * @example
 *   await moveHoldsToOrderOwner({ db, orderId, orderNumber: 'SO-00268', ownerId: cruratedPartnerId });
 *
 * @param params.orderId - zoho_sales_orders.id
 * @param params.ownerId - The partner whose wine the order is
 * @returns The lines moved, and any now short on the owner's own stock
 */
export const moveHoldsToOrderOwner = async ({
  db,
  orderId,
  orderNumber,
  ownerId,
}: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any;
  orderId: string;
  orderNumber: string;
  ownerId: string;
}) => {
  const wrong: { orderItemId: string | null }[] = await db
    .select({ orderItemId: wmsStockReservations.orderItemId })
    .from(wmsStockReservations)
    .innerJoin(wmsStock, eq(wmsStock.id, wmsStockReservations.stockId))
    .where(
      and(
        eq(wmsStockReservations.orderId, orderId),
        eq(wmsStockReservations.orderType, 'zoho'),
        eq(wmsStockReservations.status, 'active'),
        or(isNull(wmsStock.ownerId), ne(wmsStock.ownerId, ownerId)),
      ),
    );
  const lineIds = [...new Set(wrong.map((r) => r.orderItemId).filter((id): id is string => !!id))];
  if (!lineIds.length) return { moved: 0, short: [] as HoldShort[] };

  await releaseLineHolds({ db, orderItemIds: lineIds, reason: "Held from another owner's stock" });

  const lines: HoldLine[] = await db
    .select({
      id: zohoSalesOrderItems.id,
      sku: zohoSalesOrderItems.sku,
      lwin18: zohoSalesOrderItems.lwin18,
      name: zohoSalesOrderItems.name,
      description: zohoSalesOrderItems.description,
      quantity: zohoSalesOrderItems.quantity,
      unit: zohoSalesOrderItems.unit,
    })
    .from(zohoSalesOrderItems)
    .where(inArray(zohoSalesOrderItems.id, lineIds));

  const { short } = await holdLines({ db, orderType: 'zoho', orderId, orderNumber, lines, ownerId });
  return { moved: lineIds.length, short };
};

/**
 * Hold stock for every line of a Zoho sales order that is not already held
 *
 * The one place a sales order takes stock off "available". Before this, only
 * the scheduled sync held stock, and only for a brand-new order: the Sync
 * button held nothing, a line edited in Zoho lost its hold and never got it
 * back, and a held line was held again at release. So a wine on one order
 * still looked free to the next — Talbot went on Super Cellar's and City
 * Drinks' orders that way.
 *
 * Lines are matched the way release-to-pick and the pick itself match them:
 * pack-agnostic on the LWIN (a 3-pack is sold off a 6-pack), counted in
 * bottles, and held in whole cases of the pack the bay holds — so a few
 * bottles off a case hold that case, as release does, until the pick cracks
 * it. Lines already held are left alone; running it twice changes nothing.
 *
 * @example
 *   const { held, short } = await holdStockForSalesOrder({ db, orderId, orderNumber: 'SO-00140' });
 *
 * @param params.db - Drizzle handle (app or Trigger.dev)
 * @param params.orderId - zoho_sales_orders.id
 * @param params.orderNumber - The SO number, recorded on each hold
 * @param params.onlyLines - Hold only these lines, for what each still owes in
 *   its own unit (a re-sync after part of the order was picked); every line in
 *   full when left out
 * @returns Cases held, and the lines that could not be fully held
 */
const holdStockForSalesOrder = async ({
  db,
  orderId,
  orderNumber,
  onlyLines,
}: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any;
  orderId: string;
  orderNumber: string;
  onlyLines?: { id: string; quantity: number }[];
}) => {
  const allLines: {
    id: string;
    sku: string | null;
    lwin18: string | null;
    name: string;
    description: string | null;
    quantity: number;
    unit: string | null;
  }[] = await db
    .select({
      id: zohoSalesOrderItems.id,
      sku: zohoSalesOrderItems.sku,
      lwin18: zohoSalesOrderItems.lwin18,
      name: zohoSalesOrderItems.name,
      description: zohoSalesOrderItems.description,
      quantity: zohoSalesOrderItems.quantity,
      unit: zohoSalesOrderItems.unit,
    })
    .from(zohoSalesOrderItems)
    .where(eq(zohoSalesOrderItems.salesOrderId, orderId));

  const owed = onlyLines ? new Map(onlyLines.map((line) => [line.id, line.quantity])) : null;
  const lines = owed
    ? allLines.filter((line) => owed.has(line.id)).map((line) => ({ ...line, quantity: owed.get(line.id)! }))
    : allLines;

  if (!lines.length) return { held: 0, short: [] as HoldShort[] };

  const [order]: { referenceNumber: string | null; zohoSalesOrderId: string | null }[] = await db
    .select({ referenceNumber: zohoSalesOrders.referenceNumber, zohoSalesOrderId: zohoSalesOrders.zohoSalesOrderId })
    .from(zohoSalesOrders)
    .where(eq(zohoSalesOrders.id, orderId));

  const releaseOwnerId = await getReleaseOwnerForZohoOrder({
    db,
    zohoSalesOrderId: order?.zohoSalesOrderId,
    referenceNumber: order?.referenceNumber,
  });
  if (releaseOwnerId) {
    return holdLines({ db, orderType: 'zoho', orderId, orderNumber, lines, releaseOwnerId });
  }

  const owner = await getOrderStockOwner({ db, referenceNumber: order?.referenceNumber });

  if (owner) {
    await moveHoldsToOrderOwner({ db, orderId, orderNumber, ownerId: owner.ownerId });
  }

  return holdLines({ db, orderType: 'zoho', orderId, orderNumber, lines, ownerId: owner?.ownerId });
};

export default holdStockForSalesOrder;
