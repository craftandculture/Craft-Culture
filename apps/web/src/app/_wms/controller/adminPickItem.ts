import { TRPCError } from '@trpc/server';
import { and, eq, gt, ilike, inArray, like, ne, sql } from 'drizzle-orm';

import getOwnerDeliveryOwners from '@/app/_cellar/data/getOwnerDeliveryOwners';
import announcePickList from '@/app/_wms/data/announcePickList';
import getCollectorStockHolds from '@/app/_wms/data/getCollectorStockHolds';
import getOrderStockOwner from '@/app/_wms/data/getOrderStockOwner';
import db from '@/database/client';
import {
  privateClientOrders,
  wmsLocations,
  wmsPickListItems,
  wmsPickLists,
  wmsStock,
  wmsStockMovements,
  wmsStockReservations,
  zohoSalesOrders,
} from '@/database/schema';
import { wmsOperatorProcedure } from '@/lib/trpc/procedures';

import { pickItemSchema } from '../schemas/pickListSchema';
import borrowBottleHolds from '../utils/borrowBottleHolds';
import convertReservationToPick from '../utils/convertReservationToPick';
import generateMovementNumber from '../utils/generateMovementNumber';
import lwinPackAgnosticPattern from '../utils/lwinPackAgnosticPattern';
import moveBottlesToSingles from '../utils/moveBottlesToSingles';
import parseSkuPack from '../utils/parseSkuPack';
import rankStockByPack from '../utils/rankStockByPack';
import readLineVintage from '../utils/readLineVintage';
import rehomeBottleHolds from '../utils/rehomeBottleHolds';
import splitShortPick from '../utils/splitShortPick';

/**
 * Read a bottle size in millilitres from text such as "75cl", "1.5L" or "750ml"
 *
 * @param text - A product name or bottle size
 * @returns The size in ml, or null when the text names none
 */
const readSizeMl = (text: string) => {
  const match = text.match(/(\d+(?:\.\d+)?)\s*(ml|cl|l)\b/i);
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = match[2]!.toLowerCase();
  const ml = Math.round(unit === 'l' ? amount * 1000 : unit === 'cl' ? amount * 10 : amount);
  return ml > 0 ? ml : null;
};

/**
 * Mark a pick list item as picked and update stock
 * Records a movement and decrements available stock
 *
 * @example
 *   await trpcClient.wms.admin.picking.pickItem.mutate({
 *     pickListItemId: "uuid",
 *     pickedFromLocationId: "location-uuid",
 *     pickedQuantity: 5
 *   });
 */
const adminPickItem = wmsOperatorProcedure
  .input(pickItemSchema)
  .mutation(async ({ input, ctx }) => {
    const { pickListItemId, pickedFromLocationId, pickedQuantity, notes } = input;

    // Get user ID from context (adminProcedure guarantees ctx.user exists)
    const userId = ctx.user.id;

    /*
      One transaction from first read to last write, with the line, its pick
      list and the stock rows locked. Without it a double tap decremented the
      stock twice and marked the line picked twice.
    */
    /*
      The stock must have come off in full. Short means a hold or the free
      count moved under the pick; rolling back and asking for a retry is right,
      marking the line picked with the shelf count untouched is not.
    */
    const assertWholePick = (taken: number, wanted: number) => {
      if (taken < wanted) {
        throw new TRPCError({
          code: 'CONFLICT',
          message: 'This stock changed a moment ago. Try the pick again.',
        });
      }
    };

    const outcome = await db.transaction(async (tx) => {
      // Get pick list item
      const [pickListItem] = await tx
        .select({
          id: wmsPickListItems.id,
          pickListId: wmsPickListItems.pickListId,
          lwin18: wmsPickListItems.lwin18,
          productName: wmsPickListItems.productName,
          quantityCases: wmsPickListItems.quantityCases,
          quantityBottles: wmsPickListItems.quantityBottles,
          isPicked: wmsPickListItems.isPicked,
          pickedQuantity: wmsPickListItems.pickedQuantity,
          suggestedLocationId: wmsPickListItems.suggestedLocationId,
          suggestedStockId: wmsPickListItems.suggestedStockId,
        })
        .from(wmsPickListItems)
        .where(eq(wmsPickListItems.id, pickListItemId))
        // A second tap waits here for the first to finish, then sees it picked
        .for('update');

      if (!pickListItem) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'Pick list item not found',
        });
      }

      /*
        A retry of a pick that already landed (a double tap, or the scanner
        resending after a dropped connection) is answered as done rather than
        picked again. Before, nothing stopped the second request decrementing
        the stock a second time.
      */
      if (pickListItem.isPicked) {
        return { alreadyPicked: true as const, pickListItem };
      }

      // Get the pick list
      const [pickList] = await tx
        .select()
        .from(wmsPickLists)
        .where(eq(wmsPickLists.id, pickListItem.pickListId))
        .for('update');

      if (!pickList) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'Pick list not found',
        });
      }

      if (pickList.status === 'completed' || pickList.status === 'cancelled') {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: `Cannot pick from a ${pickList.status} pick list`,
        });
      }

      // Verify location exists
      const [location] = await tx
        .select()
        .from(wmsLocations)
        .where(eq(wmsLocations.id, pickedFromLocationId));

      if (!location) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'Location not found',
        });
      }

      /*
        A single-bottle line (a 1×75cl SKU) is a bottle, whatever case it sits
        in. Ihab Toma's release asked for one bottle each of wines held in 2- and
        3-bottle cases, and a whole-case pick refused every one because the pack
        did not match. Picking it as bottles cracks the case and shelves the rest.
      */
      const pickedBottles =
        input.pickedBottles ??
        (parseSkuPack(pickListItem.lwin18)?.pack === 1 ? pickedQuantity : null);
      const isBottlePick = pickedBottles != null;

      /*
        Never more than the line asks for. The quantity box was free text and the
        server took any number, so a slip of the thumb picked 60 cases against a
        6-case line and took 54 of somebody else's off the shelf.
      */
      const lineBottleCap =
        pickListItem.quantityBottles ??
        pickListItem.quantityCases * (parseSkuPack(pickListItem.lwin18)?.pack || 1);

      if (isBottlePick ? pickedBottles > lineBottleCap : pickedQuantity > pickListItem.quantityCases) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: isBottlePick
            ? `This line is for ${lineBottleCap} bottle(s). You entered ${pickedBottles}.`
            : `This line is for ${pickListItem.quantityCases} case(s). You entered ${pickedQuantity}.`,
        });
      }

      // Find this wine at the location. The pick line snapshots the LWIN it was
      // released against, but the shelf moves on — a 6-pack repacked into 3-packs
      // becomes `…-03-…` and the line's `…-06-…` row is left at zero. Matching the
      // exact code alone reports "insufficient stock" while the wine is in the
      // operator's hand, so every pack of the same wine and bottle size at this
      // bay is a candidate.
      const packPattern = lwinPackAgnosticPattern(pickListItem.lwin18);

      let candidates = await tx
        .select()
        .from(wmsStock)
        .where(
          and(
            eq(wmsStock.locationId, pickedFromLocationId),
            packPattern
              ? like(wmsStock.lwin18, packPattern)
              : eq(wmsStock.lwin18, pickListItem.lwin18),
          ),
        )
        // Held until the pick commits, so two pickers cannot both take the
        // last case off the same row
        .for('update');

      // Last resort: the product name AT THIS BAY. Lines released before their
      // wine had a usable code carry an empty or drifted LWIN, and no code can
      // ever match — the operator is standing at the right bay being told the
      // stock doesn't exist. Only trusted when every significant word matches and
      // the hits are all the same wine, so a lookalike cuvée is never picked.
      /*
        Only for a line with no usable code. A line with a proper LWIN that
        finds nothing here is a different vintage or bottle size on the shelf,
        and the name (which drops the year) matched it: a 2016 line was picked
        and booked as the 2015 in the bay, or a 75cl line as the magnum, and the
        operator was never told. That line now gets the "held elsewhere" answer.
      */
      if (candidates.length === 0 && packPattern === null) {
        const terms = pickListItem.productName
          .replace(/_/g, ' ')
          .replace(
            /\(\s*(?:single bottle|single|\d+\s*(?:x|pack|packs|bottles?|btl))\s*\)/gi,
            ' ',
          )
          .split(/[\s,\-]+/)
          .filter((term) => term.length > 2 && !/^(19|20)\d{2}$/.test(term))
          .slice(0, 8);

        if (terms.length > 0) {
          /*
      Match the producer and the product name together.

      A Zoho line names the wine the way a customer reads it — "Compass Box
      CRIMSON CASKS Blended Malt Scottish Whiskey" — while the shelf holds the
      producer in its own column and the name as "CRIMSON CASKS Blended Malt
      Scottish Whiskey". Requiring every word against product_name alone meant
      "Compass" and "Box" could never match, so an operator standing at the right
      bay with the bottle in hand was told there was no stock. Every producer-
      prefixed line failed this way.
    */
          const byName = await tx
            .select()
            .from(wmsStock)
            .where(
              and(
                eq(wmsStock.locationId, pickedFromLocationId),
                ...terms.map((term) =>
                  ilike(
                    sql`coalesce(${wmsStock.producer}, '') || ' ' || ${wmsStock.productName}`,
                    `%${term.replace(/[^\x20-\x7E]/g, '%')}%`,
                  ),
                ),
              ),
            )
            .for('update');

          /*
            The name has the year and size stripped, so they are checked here:
            a year or size the line names must be the row's, and every hit must
            be one wine in one vintage and one bottle size, or nothing is picked.
          */
          const { vintage: lineVintage } = readLineVintage(
            pickListItem.lwin18,
            pickListItem.productName,
          );
          const lineSizeMl = readSizeMl(pickListItem.productName);
          const rowKey = (row: (typeof byName)[number]) => {
            const parts = row.lwin18.split('-');
            return parts.length === 4
              ? { wine: parts[0], vintage: Number(parts[1]) || null, sizeMl: Number(parts[3]) || null }
              : { wine: row.lwin18, vintage: row.vintage ?? null, sizeMl: readSizeMl(row.bottleSize ?? '') };
          };
          const sameYearAndSize = byName.filter((row) => {
            const key = rowKey(row);
            if (lineVintage !== null && key.vintage !== lineVintage) return false;
            if (lineSizeMl !== null && key.sizeMl !== null && key.sizeMl !== lineSizeMl) return false;
            return true;
          });

          const distinctWines = new Set(
            sameYearAndSize.map((row) => {
              const key = rowKey(row);
              return `${key.wine}|${key.vintage ?? ''}|${key.sizeMl ?? ''}`;
            }),
          );
          if (distinctWines.size === 1) candidates = sameYearAndSize;
        }
      }

      if (candidates.length === 0) {
        // Say what the system DOES know. "No stock found here" leaves an operator
        // holding a bottle with nowhere to go; "it's at C-02-00" or "the system
        // thinks there are none of these anywhere" tells them what to do next.
        // Deliberately informational — nothing below is ever picked from.
        const elsewhere = packPattern
          ? await tx
              .select({
                productName: wmsStock.productName,
                quantityCases: wmsStock.quantityCases,
                locationCode: wmsLocations.locationCode,
              })
              .from(wmsStock)
              .leftJoin(wmsLocations, eq(wmsLocations.id, wmsStock.locationId))
              .where(like(wmsStock.lwin18, packPattern))
          : [];

        const withStock = elsewhere.filter((row) => row.quantityCases > 0);

        if (withStock.length > 0) {
          const where = withStock
            .map((row) => `${row.locationCode ?? '—'} (${row.quantityCases} cs)`)
            .join(', ');
          throw new TRPCError({
            code: 'NOT_FOUND',
            message: `${pickListItem.productName} is not at ${location.locationCode}. The system holds it at ${where}.`,
          });
        }

        if (elsewhere.length > 0) {
          const last = elsewhere[0];
          throw new TRPCError({
            code: 'NOT_FOUND',
            message: `The system shows 0 cases of ${last?.productName ?? pickListItem.productName} anywhere (last held at ${last?.locationCode ?? 'an unknown bay'}). The count needs correcting before this line can be picked.`,
          });
        }

        throw new TRPCError({
          code: 'NOT_FOUND',
          message: `No stock found at this location for ${pickListItem.productName}`,
        });
      }

      /*
        Wine marked not for sale leaves only on its owner's own delivery or once
        they offer it. In October 2026 a member's held bays were picked for trade
        orders because any row of the wine was accepted. Other rows of the same
        wine in this bay are still pickable.
      */
      const [pcoOrder] = await tx
        .select({ orderKind: privateClientOrders.orderKind })
        .from(privateClientOrders)
        .where(eq(privateClientOrders.id, pickList.orderId));
      // A member's own delivery may come as the PCO or as a Zoho order quoting it
      const ownDelivery = (await getOwnerDeliveryOwners([pickList.orderId])).get(
        pickList.orderId,
      );

      if (pcoOrder?.orderKind !== 'cellar_sale') {
        // Naming the order refuses pick_only rows bought for a different order (audit F1)
        const holds = await getCollectorStockHolds(candidates, { orderIds: [pickList.orderId] });
        const free = candidates.filter(
          (row) => !holds.isHeld(row) || row.ownerId === ownDelivery?.ownerId,
        );

        if (free.length === 0 && candidates.every((row) => row.pickOnly)) {
          throw new TRPCError({
            code: 'FORBIDDEN',
            message:
              `The ${pickListItem.productName} at ${location.locationCode} was bought for another order ` +
              'and is reserved for it. Do not pick it. Pick this line from another bay, or ask the office.',
          });
        }

        if (free.length === 0) {
          throw new TRPCError({
            code: 'FORBIDDEN',
            message:
              `The ${pickListItem.productName} at ${location.locationCode} belongs to ` +
              `${holds.ownerNameOf(candidates[0]?.ownerId ?? null)} and is not for sale. ` +
              'Do not pick it. Pick this line from another bay, or ask the office.',
          });
        }
        candidates = free;
      }

      /*
        A member's own delivery is their bottles and nobody else's. On
        PL-2026-0147 the right bottle left the shelf but the line pointed at
        another owner's magnum of the same wine, and the pick booked it to them.
      */
      if (ownDelivery) {
        const theirs = candidates.filter((row) => row.ownerId === ownDelivery.ownerId);
        if (theirs.length === 0) {
          throw new TRPCError({
            code: 'FORBIDDEN',
            message:
              `This is a member's own delivery, and the ${pickListItem.productName} at ` +
              `${location.locationCode} belongs to ${candidates[0]?.ownerName ?? 'someone else'}. ` +
              'Pick the member’s own bottles, or ask the office.',
          });
        }
        candidates = theirs;
      }

      /*
        A consignment order (CONSIGNMENT_CRURATED) is that owner's wine. On
        SO-00268 the scanner sent the picker to Michael Humphreys-Davies'
        Gravida Primogenita on a Crurated order and accepted it; another
        owner's case of the same wine is not a substitute.
      */
      if (!ownDelivery) {
        const [salesOrder] = await tx
          .select({ referenceNumber: zohoSalesOrders.referenceNumber })
          .from(zohoSalesOrders)
          .where(eq(zohoSalesOrders.id, pickList.orderId));
        const saleOwner = await getOrderStockOwner({ db: tx, referenceNumber: salesOrder?.referenceNumber });
        if (saleOwner) {
          const theirs = candidates.filter((row) => row.ownerId === saleOwner.ownerId);
          if (theirs.length === 0) {
            throw new TRPCError({
              code: 'FORBIDDEN',
              message:
                `This order is ${saleOwner.name}'s wine, and the ${pickListItem.productName} at ` +
                `${location.locationCode} belongs to ${candidates[0]?.ownerName ?? 'another owner'}. ` +
                `Pick ${saleOwner.name}'s own cases, or ask the office.`,
            });
          }
          candidates = theirs;
        }
      }

      const packOf = (row: (typeof candidates)[number]) => row.caseConfig ?? 12;

      // The pack the line was released against — a WHOLE-CASE pick must come from
      // that same pack, or "1 case" would quietly deliver a different bottle
      // count. A bottle pick has no such constraint: bottles are bottles.
      const linePack = parseSkuPack(pickListItem.lwin18)?.pack ?? 0;

      const canSatisfy = (row: (typeof candidates)[number]) => {
        if (isBottlePick) {
          const fromOpen = Math.min(pickedBottles, row.openBottles);
          const casesToCrack = Math.ceil((pickedBottles - fromOpen) / packOf(row));
          /*
            Physical cases, for the same reason the whole-case branch below uses
            them: availableCases excludes cases reserved for THIS order, so a
            bottle line whose stock was set aside at approval could satisfy
            nothing. Every row failed, selection fell through to the empty
            singles row left by an earlier crack, and the picker was told the
            shelf held 0 cases and 0 loose bottles while a full case sat in the
            bay. The reservation is converted below, not stepped around.
          */
          return row.quantityCases >= casesToCrack;
        }
        if (linePack > 0 && packOf(row) !== linePack) return false;
        // Physical cases, not unreserved ones — see the whole-case branch below.
        return row.quantityCases >= pickedQuantity;
      };

      // Rank by pack fit, then take the first that can actually satisfy the pick.
      // On a bottle pick, prefer a pack the request divides into exactly: 9
      // bottles off 3-packs cracks three whole cases, off 6-packs it cracks two
      // and strands 3 loose bottles on the shelf.
      const ranked = rankStockByPack(
        candidates,
        isBottlePick ? pickedBottles : linePack || 1,
      );
      const physicallyUsable = ranked.filter(canSatisfy);

      /*
        Stock free for this order first: unreserved, or held for it. On a bottle
        pick, next a sealed case that can be opened with other orders' bottle
        holds moved to its leftover; a loose bottle another order holds never
        frees anything. Château Marsau 2022 at C-05-00 was a 12-pack held for
        one bottle and a single held for another, and the pick went to the
        single and stopped, with eleven bottles spare in the case (Dec 2026).
      */
      const heldHere: { stockId: string; cases: number }[] = physicallyUsable.length
        ? await tx
            .select({
              stockId: wmsStockReservations.stockId,
              cases: sql<number>`COALESCE(SUM(${wmsStockReservations.quantityCases}), 0)::int`,
            })
            .from(wmsStockReservations)
            .where(
              and(
                inArray(
                  wmsStockReservations.stockId,
                  physicallyUsable.map((row) => row.id),
                ),
                eq(wmsStockReservations.orderId, pickList.orderId ?? ''),
                eq(wmsStockReservations.status, 'active'),
              ),
            )
            .groupBy(wmsStockReservations.stockId)
        : [];
      const freeCases = (row: (typeof candidates)[number]) =>
        row.availableCases +
        (heldHere.find((held) => held.stockId === row.id)?.cases ?? 0);
      const isFree = (row: (typeof candidates)[number]) => {
        if (!isBottlePick) return freeCases(row) >= pickedQuantity;
        const fromOpen = Math.min(pickedBottles, row.openBottles);
        return freeCases(row) >= Math.ceil((pickedBottles - fromOpen) / packOf(row));
      };
      const usable = [
        ...physicallyUsable.filter(isFree),
        ...physicallyUsable.filter(
          (row) => !isFree(row) && isBottlePick && packOf(row) > 1,
        ),
        ...physicallyUsable.filter(
          (row) => !isFree(row) && !(isBottlePick && packOf(row) > 1),
        ),
      ];
      const cleanest = isBottlePick
        ? usable
            .filter(isFree)
            .find(
              (row) =>
                row.openBottles >= pickedBottles || pickedBottles % packOf(row) === 0,
            )
        : undefined;
      const stock = cleanest ?? usable[0] ?? ranked[0];

      if (!stock) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: `No stock found at this location for ${pickListItem.productName}`,
        });
      }

      /*
        Nothing here can cover the pick, so say what IS here.

        Falling through to the best-ranked row meant reporting that row's counts,
        and the best-ranked row for a bottle pick is often an emptied singles row
        — hence "0 case(s), 0 loose bottle(s)" told to a picker looking straight
        at a full case of the same wine. Add up every row for this wine in the
        bay instead.
      */
      if (usable.length === 0) {
        const onShelf = ranked.reduce(
          (sum, row) => sum + row.quantityCases * packOf(row) + row.openBottles,
          0,
        );
        const needed = isBottlePick ? pickedBottles : pickedQuantity * (linePack || 1);

        /*
          Where the rest of it is, if the system knows.

          Short at this bay is only half an answer — the picker is standing in
          the aisle and the next question is always "so where do I walk". Same
          pack-agnostic net used when nothing matched here at all, minus this
          bay, because a split leaves the same wine spread across several.
        */
        const otherBays = packPattern
          ? await tx
              .select({
                bottles: sql<number>`(${wmsStock.quantityCases} * COALESCE(${wmsStock.caseConfig}, 12)) + ${wmsStock.openBottles}`,
                locationCode: wmsLocations.locationCode,
              })
              .from(wmsStock)
              .leftJoin(wmsLocations, eq(wmsLocations.id, wmsStock.locationId))
              .where(
                and(
                  like(wmsStock.lwin18, packPattern),
                  ne(wmsStock.locationId, pickedFromLocationId),
                  gt(wmsStock.quantityCases, 0),
                ),
              )
          : [];

        const alsoAt = otherBays
          .filter((row) => row.bottles > 0)
          .map((row) => `${row.locationCode ?? '—'} (${row.bottles} btl)`)
          .join(', ');

        throw new TRPCError({
          code: 'BAD_REQUEST',
          message:
            `Not enough at ${location.locationCode} for ${pickListItem.productName}. ` +
            `Need ${needed} bottle(s); the system holds ${onShelf} here across ${ranked.length} row(s).` +
            (alsoAt
              ? ` Also held at ${alsoAt}.`
              : ' The system holds none of it anywhere else — the count needs correcting.'),
        });
      }

      const pack = stock.caseConfig ?? 12;

      // How many sealed cases this pick removes, and what to store on the line.
      let casesRemoved: number;
      let recordedPickedQuantity: number;
      let resultMessage: string;
      /*
        The single-bottle row left behind when a case is cracked.

        Surfaced because the bottles it represents are PHYSICALLY still in the
        case they came out of, wearing that case's label. The system now says
        1x75cl and the box on the shelf says 3x75cl, and the next person to read
        it believes the box. So the screen has to be able to offer a new label,
        which it cannot do without knowing the row was made.
      */
      let remainderStockId: string | null = null;

      // Cases held for THIS order are pickable; cases held for another order
      // are not. convertReservationToPick caps the unreserved portion at
      // availableCases, so without this check the line would be marked picked
      // and a movement recorded while the stock was never decremented.
      /*
        This order's holds on the row are locked before they are counted, so a
        release running at the same moment (the Zoho sync, a cancel) either
        finishes first and the hold is not counted, or waits until this pick
        has converted it. Unlocked, both used the same hold: the pick took the
        case and the release put it back on sale.
      */
      await tx
        .select({ id: wmsStockReservations.id })
        .from(wmsStockReservations)
        .where(
          and(
            eq(wmsStockReservations.stockId, stock.id),
            eq(wmsStockReservations.orderId, pickList.orderId ?? ''),
            eq(wmsStockReservations.status, 'active'),
          ),
        )
        .for('update');

      const [heldForThisOrder] = await tx
        .select({
          cases: sql<number>`COALESCE(SUM(${wmsStockReservations.quantityCases}), 0)::int`,
          ownerId: sql<string | null>`MAX(${wmsStockReservations.ownerId}::text)`,
        })
        .from(wmsStockReservations)
        .where(
          and(
            eq(wmsStockReservations.stockId, stock.id),
            eq(wmsStockReservations.orderId, pickList.orderId ?? ''),
            eq(wmsStockReservations.status, 'active'),
          ),
        );

      /*
        The wine was set aside when it belonged to someone else.

        A reservation binds to a stock row, and ownership of that row can move
        underneath it. Picking anyway would ship this owner's wine against an
        order reserved from another's, and settle the proceeds to the wrong
        partner. Older reservations carry no owner, so those are let through
        rather than blocking a warehouse that has done nothing wrong.
      */
      if (
        heldForThisOrder?.ownerId &&
        heldForThisOrder.ownerId !== stock.ownerId
      ) {
        throw new TRPCError({
          code: 'CONFLICT',
          message: `This stock has changed owner since it was reserved. It is now held for ${stock.ownerName}. Re-reserve the order before picking it.`,
        });
      }

      if (isBottlePick) {
        // --- Split-case (bottle) pick ---
        // Draw from already-open bottles first, then crack sealed cases as needed.
        const takeFromOpen = Math.min(pickedBottles, stock.openBottles);
        const shortfallBottles = pickedBottles - takeFromOpen;
        casesRemoved = Math.ceil(shortfallBottles / pack);

        if (stock.quantityCases < casesRemoved) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: `Not enough at ${location.locationCode} to pick ${pickedBottles} bottle(s). On the shelf: ${stock.quantityCases} case(s), ${stock.openBottles} loose bottle(s).`,
          });
        }

        // Same rule as a whole-case pick: this order's own hold is pickable,
        // another order's is not.
        const pickableCases = stock.availableCases + (heldForThisOrder?.cases ?? 0);

        // Bottles left over once this pick is taken. They become REAL single
        // bottle stock rather than an open_bottles counter nothing else reads —
        // see moveBottlesToSingles for why that counter made stock invisible.
        const leftover = stock.openBottles + casesRemoved * pack - pickedBottles;

        /*
          A case held for another order's single bottle can still be opened when
          the leftover covers that order: its hold moves to the singles below.
        */
        const borrowed =
          pickableCases < casesRemoved
            ? await borrowBottleHolds({
                stockId: stock.id,
                orderId: pickList.orderId ?? '',
                pack,
                leftover,
                casesShort: casesRemoved - pickableCases,
                db: tx,
              })
            : null;

        if (pickableCases < casesRemoved && !borrowed) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: `${stock.quantityCases} case(s) are at ${location.locationCode} but reserved for another order. Free them there, or pick from a different bay.`,
          });
        }

        /*
          Cracking a reserved case goes through the same conversion a whole-case
          pick uses.

          Decrementing availableCases by hand here double-counted every reserved
          case: availableCases had already been reduced when the order was
          approved, so subtracting again drove it negative, and reservedCases was
          left pointing at a case that had physically gone. That is the residue
          behind bays reading as held with nothing holding them.
        */
        if (casesRemoved > 0) {
          const converted = await convertReservationToPick({
            stockId: stock.id,
            orderId: pickList.orderId ?? '',
            quantityCases: casesRemoved,
            db: tx,
          });
          assertWholePick(converted.totalPicked, casesRemoved);
        }

        await tx
          .update(wmsStock)
          .set({
            // Whatever this row was carrying loose has been moved into singles.
            openBottles: 0,
            updatedAt: new Date(),
          })
          .where(eq(wmsStock.id, stock.id));

        const singlesId =
          pack > 1
            ? await moveBottlesToSingles({
                sourceStockId: stock.id,
                bottles: leftover,
                performedBy: userId,
                db: tx,
              })
            : null;

        remainderStockId = singlesId;

        if (borrowed) {
          if (!singlesId) {
            throw new TRPCError({
              code: 'BAD_REQUEST',
              message: `The case at ${location.locationCode} is held for another order and its bottles could not be set aside for it. Ask the office.`,
            });
          }
          await rehomeBottleHolds({ holds: borrowed, singlesId, db: tx });
        }

        // A pick straight off a singles row leaves nothing over to move.
        if (!singlesId && leftover > 0 && pack === 1) {
          await tx
            .update(wmsStock)
            .set({
              quantityCases: sql`${wmsStock.quantityCases} + ${leftover}`,
              availableCases: sql`${wmsStock.availableCases} + ${leftover}`,
              updatedAt: new Date(),
            })
            .where(eq(wmsStock.id, stock.id));
        }

        recordedPickedQuantity = pickedBottles;
        resultMessage =
          `Picked ${pickedBottles} bottle(s) from ${location.locationCode}` +
          (casesRemoved > 0 ? `, cracked ${casesRemoved} case(s)` : '') +
          (singlesId ? `; ${leftover} single bottle(s) back on the shelf` : '');
      } else {
        // --- Whole-case pick ---
        // Gate on what is PHYSICALLY in the bay. availableCases excludes reserved
        // cases — including the ones reserved for THIS order when it was
        // approved — so checking it meant an operator could never pick the stock
        // that had been set aside for the order they were picking. The
        // reservation is converted below rather than blocking the pick.
        if (stock.quantityCases < pickedQuantity) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: `Insufficient stock at ${location.locationCode}. On the shelf: ${stock.quantityCases} case(s), requested: ${pickedQuantity}.`,
          });
        }

        const pickable = stock.availableCases + (heldForThisOrder?.cases ?? 0);
        if (pickable < pickedQuantity) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: `${stock.quantityCases} case(s) are at ${location.locationCode} but reserved for another order. Free them there, or pick from a different bay.`,
          });
        }

        const converted = await convertReservationToPick({
          stockId: stock.id,
          orderId: pickList.orderId ?? '',
          quantityCases: pickedQuantity,
          db: tx,
        });
        assertWholePick(converted.totalPicked, pickedQuantity);

        casesRemoved = pickedQuantity;
        recordedPickedQuantity = pickedQuantity;
        resultMessage = `Picked ${pickedQuantity} cases from ${location.locationCode}`;
      }

      // Update pick list item
      const [updatedItem] = await tx
        .update(wmsPickListItems)
        .set({
          pickedFromLocationId,
          pickedStockId: stock.id,
          pickedQuantity: recordedPickedQuantity,
          pickedAt: new Date(),
          pickedBy: userId,
          isPicked: true,
          notes,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(wmsPickListItems.id, pickListItemId),
            sql`${wmsPickListItems.isPicked} IS NOT TRUE`,
          ),
        )
        .returning();

      if (!updatedItem) {
        throw new TRPCError({
          code: 'CONFLICT',
          message: 'This line was picked by someone else a moment ago. Refresh the list.',
        });
      }

      // Less than the line asked for: the rest stays on the list to be picked
      const pickedInLineUnits =
        pickListItem.quantityBottles != null
          ? isBottlePick
            ? pickedBottles
            : casesRemoved * pack
          : !isBottlePick || parseSkuPack(pickListItem.lwin18)?.pack === 1
            ? recordedPickedQuantity
            : null;
      const shortRemainder =
        pickedInLineUnits != null
          ? await splitShortPick({ line: pickListItem, picked: pickedInLineUnits, db: tx })
          : null;
      if (shortRemainder) {
        resultMessage += `. ${shortRemainder.quantity} ${shortRemainder.unit} still to pick on this line`;
      }

      // Record movement
      const movementNumber = await generateMovementNumber(tx);
      await tx.insert(wmsStockMovements).values({
        movementNumber,
        movementType: 'pick',
        // The code actually taken off the shelf, which may be a repacked pack
        // rather than the one the line was released against.
        lwin18: stock.lwin18,
        productName: pickListItem.productName,
        quantityCases: casesRemoved,
        // What physically left the shelf. A split-case pick removes 0 whole
        // cases, so cases alone reads as nothing having moved.
        quantityBottles: isBottlePick ? pickedBottles : casesRemoved * pack,
        fromLocationId: pickedFromLocationId,
        // Whose bottles these were, so they move to "left the warehouse" on the
        // owner's statement instead of vanishing from it (Index 3.0)
        fromOwnerId: stock.ownerId,
        stockId: stock.id,
        orderId: pickList.orderId,
        notes: isBottlePick
          ? `Pick list ${pickList.pickListNumber} — ${pickedBottles} bottle(s) (split-case)`
          : `Pick list ${pickList.pickListNumber}`,
        performedBy: userId,
        performedAt: new Date(),
      });

      // Update pick list status and counts
      const newStatus =
        pickList.status === 'pending' ? 'in_progress' : pickList.status;

      await tx
        .update(wmsPickLists)
        .set({
          pickedItems: sql`${wmsPickLists.pickedItems} + 1`,
          status: newStatus,
          startedAt: pickList.startedAt ?? new Date(),
          updatedAt: new Date(),
        })
        .where(eq(wmsPickLists.id, pickList.id));

      /*
        What the picker now has to relabel.

        Read back rather than assembled from what we just wrote, so the label
        carries the row as it actually stands — the singles row is merged into an
        existing one where the bay already held singles, and its count is then
        the total on the shelf, not the bottles from this case alone.
      */
      const [remainder] = remainderStockId
        ? await tx
            .select({
              stockId: wmsStock.id,
              lwin18: wmsStock.lwin18,
              productName: wmsStock.productName,
              bottles: wmsStock.quantityCases,
              locationCode: wmsLocations.locationCode,
            })
            .from(wmsStock)
            .leftJoin(wmsLocations, eq(wmsStock.locationId, wmsLocations.id))
            .where(eq(wmsStock.id, remainderStockId))
        : [];

      return {
        alreadyPicked: false as const,
        pickList,
        updatedItem,
        resultMessage,
        recordedPickedQuantity,
        remainder,
      };
    });

    if (outcome.alreadyPicked) {
      return {
        success: true,
        alreadyPicked: true,
        item: outcome.pickListItem,
        message: 'Already picked',
        remainder: null,
      };
    }

    const { pickList, updatedItem, resultMessage, recordedPickedQuantity, remainder } = outcome;

    // First line picked: tell #warehouse-activity the list is under way
    if (pickList.status === 'pending') {
      await announcePickList(pickList.id, 'started', ctx.user.name);
    }

    return {
      success: true,
      item: updatedItem,
      message: resultMessage,
      /*
        Null on an ordinary pick. Present when a case was cracked, and then the
        shelf is carrying a box whose printed pack is now wrong.
      */
      remainder: remainder
        ? {
            ...remainder,
            // The bottles leaving in the outbound box, which gets a label of its own
            pickedBottles: recordedPickedQuantity,
            pickListNumber: pickList.pickListNumber,
          }
        : null,
    };
  });

export default adminPickItem;
