/**
 * Release Zoho Sales Order to Pick
 *
 * Directly creates a pick list for an invoiced Zoho sales order.
 * Skips the 'approved' state - goes directly from 'synced' to 'picking'.
 * Only works for orders Zoho has billed — see isPickableZohoStatus.
 */

import { TRPCError } from '@trpc/server';
import { and, eq, gt, ilike, inArray, like, or, sql } from 'drizzle-orm';
import { z } from 'zod';

import getOwnerDeliveryOwners from '@/app/_cellar/data/getOwnerDeliveryOwners';
import getPaymentsBoard from '@/app/_payments/data/getPaymentsBoard';
import overdueForCustomer from '@/app/_payments/utils/overdueForCustomer';
import notePickListUpdate from '@/app/_warehouseUpdates/data/notePickListUpdate';
import announcePickList from '@/app/_wms/data/announcePickList';
import getCollectorStockHolds from '@/app/_wms/data/getCollectorStockHolds';
import getOrderStockOwner from '@/app/_wms/data/getOrderStockOwner';
import generatePickListNumber from '@/app/_wms/utils/generatePickListNumber';
import { moveHoldsToOrderOwner } from '@/app/_wms/utils/holdStockForSalesOrder';
import lwinPackAgnosticPattern from '@/app/_wms/utils/lwinPackAgnosticPattern';
import normalizeLwin18 from '@/app/_wms/utils/normalizeLwin18';
import planHeldPicks from '@/app/_wms/utils/planHeldPicks';
import planOutstandingRelease from '@/app/_wms/utils/planOutstandingRelease';
import rankStockByPack from '@/app/_wms/utils/rankStockByPack';
import { readOrderedPackOrNull } from '@/app/_wms/utils/readOrderedPack';
import db from '@/database/client';
import {
  wmsLocations,
  wmsPickListItems,
  wmsPickLists,
  wmsStock,
  wmsStockReservations,
  zohoSalesOrderItems,
  zohoSalesOrders,
} from '@/database/schema';
import { wmsOperatorProcedure } from '@/lib/trpc/procedures';
import logger from '@/utils/logger';
import tryCatch from '@/utils/tryCatch';

import getReleaseTypes from '../data/getReleaseTypes';
import recordReleaseType from '../data/recordReleaseType';
import tagInvoiceFromRelease from '../data/tagInvoiceFromRelease';
import isPickableZohoStatus from '../utils/isPickableZohoStatus';

const adminReleaseToPick = wmsOperatorProcedure
  .input(
    z.object({
      salesOrderId: z.string().uuid(),
      /** The person saw the overdue-invoice warning and chose to release anyway */
      releaseDespiteOverdue: z.boolean().optional(),
    }),
  )
  .mutation(async ({ input, ctx }) => {
    const { salesOrderId } = input;

    // Get the sales order
    const [order] = await db
      .select()
      .from(zohoSalesOrders)
      .where(eq(zohoSalesOrders.id, salesOrderId));

    if (!order) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Sales order not found',
      });
    }

    // Must be billed in Zoho — see isPickableZohoStatus for part-invoiced
    if (!isPickableZohoStatus(order.zohoStatus)) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: `Order must be invoiced in Zoho before release. Current Zoho status: ${order.zohoStatus}`,
      });
    }

    /*
      Wine going out to a customer who is behind on paying. Not a block: a
      prepaid or agreed order may be right to send. The screen shows the
      warning and asks for "Release anyway", which comes back as
      releaseDespiteOverdue. Checked here, before anything is written, so no
      screen can skip it. A board that cannot be read never stops a release.
    */
    if (!input.releaseDespiteOverdue) {
      const [board] = await tryCatch(getPaymentsBoard());
      const warning = board
        ? overdueForCustomer(board.groups, order.customerName, {
            // sums owed are for the office; the warehouse sees that it is overdue
            amounts: ctx.user.role === 'admin',
          })
        : null;

      if (warning) {
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message: `${warning} Release ${order.salesOrderNumber} anyway?`,
        });
      }
    } else {
      logger.info('Released despite overdue invoices', {
        salesOrderId,
        salesOrderNumber: order.salesOrderNumber,
        customer: order.customerName,
        by: ctx.user.email,
      });
    }

    /*
      Consignment, outright, PCO or prepaid is decided here, when the goods go
      out (Sophie, 19 Nov 2026), and chosen by a person on every release that is
      not a private client order (23 Nov): the customer and Zoho tag only
      suggest, because the types settle in opposite directions.
    */
    const [releaseType] = await getReleaseTypes([salesOrderId]);

    if (!releaseType?.type) {
      throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message: `${order.salesOrderNumber}: choose consignment, outright sale or prepaid for this order before releasing it.`,
      });
    }

    await recordReleaseType(salesOrderId, releaseType.type, ctx.user.id);

    // Get order items
    const orderItems = await db
      .select()
      .from(zohoSalesOrderItems)
      .where(eq(zohoSalesOrderItems.salesOrderId, salesOrderId));

    if (orderItems.length === 0) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Sales order has no items',
      });
    }

    /*
      Release what is still owed, not the order over again.

      An order amended after its pick was finished used to be refused outright
      — "pick list already exists" — so the added cases were picked by hand and
      the system never learned of them. What decides the question is not
      whether the order has been released but whether anything is outstanding.
    */
    const priorPickLists = await db
      .select({
        id: wmsPickLists.id,
        status: wmsPickLists.status,
        createdAt: wmsPickLists.createdAt,
      })
      .from(wmsPickLists)
      .where(eq(wmsPickLists.orderId, salesOrderId));

    /*
      An open pick list already holds the lines it has not got to yet. Counting
      those as outstanding would release them a second time and send two people
      to the same bay for the same case.
    */
    const openPick = priorPickLists.find(
      (list) => list.status === 'pending' || list.status === 'in_progress',
    );

    if (openPick) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message:
          'This order already has a pick list in progress. Finish or cancel it before releasing anything further.',
      });
    }

    const priorItems = priorPickLists.length
      ? await db
          .select({
            lwin18: wmsPickListItems.lwin18,
            quantityCases: wmsPickListItems.quantityCases,
            quantityBottles: wmsPickListItems.quantityBottles,
            isPicked: wmsPickListItems.isPicked,
          })
          .from(wmsPickListItems)
          .where(
            inArray(
              wmsPickListItems.pickListId,
              priorPickLists.map((list) => list.id),
            ),
          )
      : [];

    const plan = planOutstandingRelease(
      orderItems.map((item) => ({
        id: item.id,
        sku: item.sku,
        lwin18: item.lwin18,
        name: item.name,
        unit: item.unit,
        quantity: item.quantity,
        createdAt: item.createdAt,
      })),
      priorItems,
      {
        lastPickListAt: priorPickLists.reduce<Date | null>(
          (latest, list) =>
            list.createdAt && (!latest || list.createdAt > latest)
              ? list.createdAt
              : latest,
          null,
        ),
      },
    );

    const isTopUp = priorPickLists.length > 0;

    if (plan.toRelease.length === 0) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: isTopUp
          ? 'Nothing outstanding on this order — every line has already been picked.'
          : 'Sales order has no items to release',
      });
    }

    // The quantity each line still owes, in the unit that line is written in.
    const outstandingByItem = new Map(
      plan.toRelease.map((entry) => [entry.line.id, entry.releaseQuantity]),
    );

    const itemsToRelease = orderItems
      .filter((item) => outstandingByItem.has(item.id))
      .map((item) => ({
        ...item,
        quantity: outstandingByItem.get(item.id) ?? item.quantity,
      }));

    // Generate pick list number
    const pickListNumber = await generatePickListNumber();

    // Create pick list
    const [pickList] = await db
      .insert(wmsPickLists)
      .values({
        pickListNumber,
        orderId: salesOrderId,
        orderNumber: order.salesOrderNumber,
        totalItems: itemsToRelease.length,
        pickedItems: 0,
      })
      .returning();

    /*
      A double press (or two people releasing at once) both pass the "no open
      pick list" check above and each create one. Now that ours is in the
      table, look again: if another open list for this order was created
      first, ours is withdrawn before any line or reservation is made.
    */
    if (!pickList) {
      throw new TRPCError({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'The pick list could not be created. Try again.',
      });
    }

    {
      const openLists = await db
        .select({ id: wmsPickLists.id, createdAt: wmsPickLists.createdAt })
        .from(wmsPickLists)
        .where(
          and(
            eq(wmsPickLists.orderId, salesOrderId),
            inArray(wmsPickLists.status, ['pending', 'in_progress']),
          ),
        );

      const first = openLists.sort(
        (a, b) =>
          (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0) || a.id.localeCompare(b.id),
      )[0];

      if (first && first.id !== pickList.id) {
        await db.delete(wmsPickLists).where(eq(wmsPickLists.id, pickList.id));
        throw new TRPCError({
          code: 'CONFLICT',
          message: 'This order has just been released by someone else. Refresh to see its pick list.',
        });
      }
    }

    // Create pick list items with suggested locations
    const pickListItems = [];
    const unresolvedItems: string[] = [];
    const shortOnRelease: string[] = [];
    let reservedCases = 0;

    // A member's own delivery, raised in Zoho with the PCO as its reference
    const ownDelivery = (await getOwnerDeliveryOwners([order.id])).get(order.id);

    /*
      A consignment order (CONSIGNMENT_CRURATED) is its owner's wine and nobody
      else's. Holds taken from another owner's rows are moved first, so release
      finds them on the owner's own cases rather than following them elsewhere.
    */
    const saleOwner = await getOrderStockOwner({ db, referenceNumber: order.referenceNumber });
    if (saleOwner) {
      await moveHoldsToOrderOwner({
        db,
        orderId: order.id,
        orderNumber: order.salesOrderNumber,
        ownerId: saleOwner.ownerId,
      });
    }

    // Held cases already split onto earlier lines, by stock row
    const heldUsed = new Map<string, number>();

    for (const item of itemsToRelease) {
      // Normalize LWIN18 to dashed format (Zoho imports may lack dashes)
      const itemLwin18 = item.lwin18 ? normalizeLwin18(item.lwin18) : null;

      // Try multiple matching strategies to find stock
      let availableStock: {
        stockId: string;
        locationId: string;
        locationCode: string;
        availableCases: number;
        quantityCases: number;
        lwin18: string;
        productName: string;
        caseConfig: number | null;
        ownerId: string;
        notForSale: boolean;
        pickOnly: boolean;
        storageMethod: string | null;
        locationLevel: string | null;
      }[] = [];

      const stockSelect = {
        stockId: wmsStock.id,
        locationId: wmsStock.locationId,
        locationCode: wmsLocations.locationCode,
        availableCases: wmsStock.availableCases,
        quantityCases: wmsStock.quantityCases,
        lwin18: wmsStock.lwin18,
        productName: wmsStock.productName,
        caseConfig: wmsStock.caseConfig,
        ownerId: wmsStock.ownerId,
        notForSale: wmsStock.notForSale,
        pickOnly: wmsStock.pickOnly,
        storageMethod: sql<string | null>`${wmsLocations.storageMethod}::text`,
        locationLevel: wmsLocations.level,
      };

      // Strategy 1: Match by LWIN18, PACK-AGNOSTIC — the ordered pack and the
      // pack the wine is physically cased in are allowed to differ (invoice a
      // 3-pack, hold a 6-pack: same wine, same bay, broken at pick time). An
      // exact-pack match is ranked first below, so this only widens the net.
      const packPattern =
        lwinPackAgnosticPattern(itemLwin18) ??
        lwinPackAgnosticPattern(item.sku ? normalizeLwin18(item.sku) : null);

      if (packPattern) {
        availableStock = await db
          .select(stockSelect)
          .from(wmsStock)
          .innerJoin(wmsLocations, eq(wmsLocations.id, wmsStock.locationId))
          .where(
            and(
              like(wmsStock.lwin18, packPattern),
              or(gt(wmsStock.quantityCases, 0), gt(wmsStock.openBottles, 0)),
            ),
          )
          .orderBy(wmsStock.availableCases);
      }

      // Strategy 2: Exact LWIN18 for codes that aren't in LWIN7-VVVV-PP-SSSSS
      // shape (supplier codes, mis-dashed values) — no pattern to widen on.
      if (availableStock.length === 0 && !packPattern) {
        const exactCodes = [
          itemLwin18,
          item.sku ? normalizeLwin18(item.sku) : null,
        ].filter((code): code is string => !!code);

        for (const code of exactCodes) {
          availableStock = await db
            .select(stockSelect)
            .from(wmsStock)
            .innerJoin(wmsLocations, eq(wmsLocations.id, wmsStock.locationId))
            .where(
              and(
                eq(wmsStock.lwin18, code),
                or(gt(wmsStock.quantityCases, 0), gt(wmsStock.openBottles, 0)),
              ),
            )
            .orderBy(wmsStock.availableCases);
          if (availableStock.length > 0) break;
        }
      }

      // Strategy 3: Match by product name (case-insensitive, ALL terms must match)
      if (availableStock.length === 0 && item.name) {
        // Extract key words from product name for matching. Exclude vintage
        // years (e.g. "2022") — WMS stock product names don't carry the
        // vintage (it lives in a separate column), so requiring the year to
        // appear in the name would make every match fail. Pack suffixes Zoho
        // carries in the name ("(3 pack)", "(6x)", "(single bottle)") aren't in
        // the stock name either, so they're stripped rather than required.
        const searchTerms = item.name
          .replace(/_/g, ' ')
          .replace(
            /\(\s*(?:single bottle|\d+\s*(?:x|pack|packs|bottles?|btl))\s*\)/gi,
            ' ',
          )
          .split(/[\s,\-]+/)
          .filter((word) => word.length > 2 && !/^(19|20)\d{2}$/.test(word))
          .slice(0, 8); // Use up to 8 significant words for better disambiguation

        if (searchTerms.length > 0) {
          // Build AND conditions — all terms must appear in product name. A
          // non-ASCII char becomes a wildcard so `François` on the order still
          // matches `Francois` in stock.
          const conditions = searchTerms.map((term) =>
            ilike(
              wmsStock.productName,
              `%${term.replace(/[^\x20-\x7E]/g, '%')}%`,
            ),
          );

          availableStock = await db
            .select({
              stockId: wmsStock.id,
              locationId: wmsStock.locationId,
              locationCode: wmsLocations.locationCode,
              availableCases: wmsStock.availableCases,
              quantityCases: wmsStock.quantityCases,
              lwin18: wmsStock.lwin18,
              productName: wmsStock.productName,
              caseConfig: wmsStock.caseConfig,
              ownerId: wmsStock.ownerId,
              notForSale: wmsStock.notForSale,
              pickOnly: wmsStock.pickOnly,
              storageMethod: sql<string | null>`${wmsLocations.storageMethod}::text`,
              locationLevel: wmsLocations.level,
            })
            .from(wmsStock)
            .innerJoin(wmsLocations, eq(wmsLocations.id, wmsStock.locationId))
            .where(
              and(
                ...conditions,
                or(gt(wmsStock.quantityCases, 0), gt(wmsStock.openBottles, 0)),
              ),
            )
            .orderBy(wmsStock.availableCases);
        }
      }

      // Resolve the pick in BOTTLES so a single ordered from a larger case is
      // picked by the bottle (cracking the case) instead of pulling the whole
      // case. Zoho lines carry a unit ('Case'/'Cases'/'Bottle') and a pack
      // description ('1x75cl', '6x75cl'). The ordered pack is the bottles per
      // ordered "case"; the stock pack is how the wine is physically cased.
      const isBottleUnit = /^bottle/i.test((item.unit ?? '').trim());
      const knownPack = readOrderedPackOrNull(item.sku, item.description);
      // Only for ranking the bays below; the pack that decides quantities is
      // settled once the stock is known.
      const orderedPack = knownPack ?? 1;

      /*
        Bottles to rank bays against, before a bay is chosen.

        Resolving the true figure needs the stock's pack, which needs a bay,
        which needs this — so ranking uses the stated pack (or one) and the
        quantities are settled again below once a bay is known. Reading the
        final value here instead would touch it before it is defined.
      */
      const rankingBottles = isBottleUnit
        ? item.quantity
        : orderedPack * item.quantity;

      // Cases to pull from a bay holding this pack. A whole-case pick ONLY when
      // full cases of the pack the stock is held in were ordered; otherwise the
      // pick engine cracks the case at pick time (e.g. a 3x75cl off a 6-pack).
      const casesNeededFor = (pack: number) =>
        !isBottleUnit && pack === orderedPack
          ? item.quantity
          : Math.max(1, Math.ceil(rankingBottles / pack));

      // Rank the candidate bays by pack fit — shared with the pick-list screen's
      // preview so the bay an operator was shown is the bay they're sent to.
      const packOf = (caseConfig: number | null) =>
        caseConfig && caseConfig > 0 ? caseConfig : orderedPack;
      // Wine held for its owner is not trade stock unless they have offered it
      // except on the owner's own delivery, which reaches here as a Zoho order quoting its PCO
      /*
        Passing the order lets "reserved for orders" (pick_only) rows bought
        for a different order count as held (audit F1): a trade order no
        longer takes a private client's purchase once free stock runs short.
      */
      const holds = await getCollectorStockHolds(
        availableStock.map((s) => ({ ...s, id: s.stockId })),
        { orderIds: [order.id] },
      );
      const blocked = (s: (typeof availableStock)[number]) =>
        holds.isHeld({ ...s, id: s.stockId }) && s.ownerId !== ownDelivery?.ownerId;
      const heldForMembers = availableStock.filter(blocked);
      availableStock = availableStock.filter((s) => !blocked(s));
      /*
        A member's own delivery is their bottles and nobody else's: the
        scanner refuses any other owner's row (adminPickItem), so suggesting
        and holding one stranded the line with a hold on C&C's case (audit F6).
      */
      const otherOwners = saleOwner
        ? availableStock.filter((s) => s.ownerId !== saleOwner.ownerId)
        : ownDelivery
          ? availableStock.filter((s) => s.ownerId !== ownDelivery.ownerId)
          : [];
      if (saleOwner) availableStock = availableStock.filter((s) => s.ownerId === saleOwner.ownerId);
      else if (ownDelivery) availableStock = availableStock.filter((s) => s.ownerId === ownDelivery.ownerId);
      /*
        Stock bought for this order goes first; stock reserved for orders but
        not traced to one goes last, so free stock is used before it. The sort
        is stable, so the pack ranking holds within each group.
      */
      const pickOnlyRank = (s: (typeof availableStock)[number]) => {
        if (!s.pickOnly) return 1;
        return holds.pickOnlyClaimOf(s.stockId) === 'this_order' ? 0 : 2;
      };
      availableStock = rankStockByPack(availableStock, orderedPack).sort(
        (a, b) => pickOnlyRank(a) - pickOnlyRank(b),
      );

      // Prefer a bay with enough UNRESERVED stock; fall back to one that
      // physically holds the wine. Gating the search on availableCases meant a
      // fully-reserved wine looked like no stock at all — including stock
      // reserved for THIS order at approval — and the line was released with no
      // bay and no LWIN, which is what strands an operator at the shelf.
      /*
        Stock already held for this line — by the sync when the order came in,
        or after an edit — is where the pick should go, and must not be held a
        second time below. Holding it again took the same cases twice off
        "available".
      */
      const existingHolds: { stockId: string; quantityCases: number; quantityBottles: number | null }[] = await db
        .select({
          stockId: wmsStockReservations.stockId,
          quantityCases: wmsStockReservations.quantityCases,
          quantityBottles: wmsStockReservations.quantityBottles,
        })
        .from(wmsStockReservations)
        .where(
          and(
            eq(wmsStockReservations.orderItemId, item.id),
            eq(wmsStockReservations.status, 'active'),
          ),
        );
      const alreadyHeldCases = existingHolds.reduce((sum, h) => sum + h.quantityCases, 0);
      // A line sharing another order's held case holds bottles, not cases
      const sharesHeldCase = existingHolds.some((h) => h.quantityCases === 0 && (h.quantityBottles ?? 0) > 0);
      const isHeld = alreadyHeldCases > 0 || sharesHeldCase;

      /*
        Held in two bays: one line per bay, lower first, rather than sending
        the picker to whichever single bay has enough free on its own.
      */
      const heldPlan =
        !isBottleUnit && knownPack && alreadyHeldCases > 0
          ? await planHeldPicks({
              orderId: order.id,
              lwin18: itemLwin18 ?? (item.sku ? normalizeLwin18(item.sku) : ''),
              casesNeeded: item.quantity,
              orderedPack: knownPack,
              used: heldUsed,
              db,
            })
          : null;
      if (heldPlan) {
        for (const bay of heldPlan) {
          const [splitItem] = await db
            .insert(wmsPickListItems)
            .values({
              pickListId: pickList.id,
              lwin18: bay.lwin18,
              productName: item.name,
              quantityCases: bay.cases,
              quantityBottles: null,
              suggestedLocationId: bay.locationId,
              suggestedStockId: bay.stockId,
              notes: `Split: ${heldPlan.map((b) => `${b.locationCode} × ${b.cases}`).join(', ')}`,
            })
            .returning();
          pickListItems.push(splitItem);
        }
        await db
          .update(zohoSalesOrderItems)
          .set({ stockId: heldPlan[0]!.stockId })
          .where(eq(zohoSalesOrderItems.id, item.id));
        continue;
      }

      const suggestedStock =
        availableStock.find((s) => existingHolds.some((h) => h.stockId === s.stockId)) ??
        availableStock.find(
          (s) => s.availableCases >= casesNeededFor(packOf(s.caseConfig)),
        ) ??
        availableStock.find(
          (s) => s.quantityCases >= casesNeededFor(packOf(s.caseConfig)),
        ) ??
        availableStock[0];

      const stockPack = packOf(suggestedStock?.caseConfig ?? null);
      /*
        Nobody stated a pack. On a Cases line that means the pack the stock is
        held in, not one bottle. SOT-CAS-750-BTL-UAE-BLC carries no pack and its
        description none either, so 20 cases released as 20 bottles: the pick
        cracked four 6-packs, moved 4 cases off the bay instead of 20, and left
        four loose bottles on a singles row.
      */
      const effectiveOrderedPack = knownPack ?? (isBottleUnit ? 1 : stockPack);
      const orderedBottles = isBottleUnit
        ? item.quantity
        : effectiveOrderedPack * item.quantity;
      const wholeCase = !isBottleUnit && effectiveOrderedPack === stockPack;
      const quantityBottles = wholeCase ? null : orderedBottles;
      const casesNeeded = wholeCase ? item.quantity : casesNeededFor(stockPack);

      if (!suggestedStock) {
        unresolvedItems.push(item.name);
      }

      const [pickListItem] = await db
        .insert(wmsPickListItems)
        .values({
          pickListId: pickList.id,
          // Prefer the matched stock's LWIN, then the order's own lwin18
          // column, then the SKU normalised to LWIN18 shape. That last fallback
          // matters: zohoSalesOrderItems.lwin18 is usually null (the code lives
          // in `sku`), so without it an unmatched line was released with an
          // EMPTY code — and an empty code can never find stock at the bay,
          // which reads on the scanner as "No stock found at this location".
          lwin18:
            suggestedStock?.lwin18 ??
            itemLwin18 ??
            (item.sku ? normalizeLwin18(item.sku) : ''),
          productName: item.name,
          quantityCases: casesNeeded,
          quantityBottles,
          suggestedLocationId: suggestedStock?.locationId ?? null,
          suggestedStockId: suggestedStock?.stockId ?? null,
          notes: !suggestedStock
            ? otherOwners.length > 0 && saleOwner
              ? `UNRESOLVED: this order is ${saleOwner.name}'s wine and they hold none of it — the stock at ${[...new Set(otherOwners.map((h) => h.locationCode))].join(', ')} belongs to another owner, do not pick it`
              : otherOwners.length > 0 && ownDelivery
              ? `UNRESOLVED: this is a member's own delivery (${ownDelivery.pcoNumber}) and they hold none of this wine — the stock at ${[...new Set(otherOwners.map((h) => h.locationCode))].join(', ')} belongs to another owner, do not pick it`
              : heldForMembers.length > 0
              ? `UNRESOLVED: the only stock of this wine (${heldForMembers.map((h) => h.locationCode).join(', ')}) is held for its owner, not for sale — do not pick it`
              : 'UNRESOLVED: no matching stock found at release — check the wine/vintage before picking'
            : !isHeld && suggestedStock.availableCases < casesNeeded
              ? `RESERVED: ${suggestedStock.locationCode} physically holds this wine but it is reserved for another order — confirm before picking`
              : null,
        })
        .returning();

      pickListItems.push(pickListItem);

      // Update zoho sales order item with stock reference
      if (suggestedStock) {
        await db
          .update(zohoSalesOrderItems)
          .set({ stockId: suggestedStock.stockId })
          .where(eq(zohoSalesOrderItems.id, item.id));

        /*
          Hold the stock that has just been promised to this order.

          Nothing reserved at release before: reservation happened only when an
          order was first inserted by the Zoho sync, matching on the exact
          pack. An order placed before its wine arrived reserved nothing and
          was never retried, and a 6-pack invoiced off a 12-pack reserved
          nothing at all — so released orders sat against stock the catalogue
          still offered for sale.

          Reserving here reuses the pack-agnostic resolution above, which is
          the same matching the picker will use at the bay.
        */
        /*
          Checked and written under a row lock, in one transaction (audit F4).
          The availableCases read above is unlocked and can be stale: two
          releases, or a release beside the 5-minute sync's holdLines, both
          saw the last case free and both held it, so available went to -1
          and two pick lists were sent to one case. The row is locked, its
          availability re-read, and the hold is never more than is free.
        */
        const held = isHeld
          ? 0
          : await db.transaction(async (tx) => {
              const [row] = await tx
                .select({ availableCases: wmsStock.availableCases })
                .from(wmsStock)
                .where(eq(wmsStock.id, suggestedStock.stockId))
                .for('update');
              const take = Math.min(casesNeeded, Math.max(row?.availableCases ?? 0, 0));
              if (take <= 0) return 0;

              const [updated] = await tx
                .update(wmsStock)
                .set({
                  reservedCases: sql`${wmsStock.reservedCases} + ${take}`,
                  availableCases: sql`${wmsStock.availableCases} - ${take}`,
                  updatedAt: new Date(),
                })
                .where(and(eq(wmsStock.id, suggestedStock.stockId), sql`${wmsStock.availableCases} >= ${take}`))
                .returning({ id: wmsStock.id });
              if (!updated) return 0;

              await tx.insert(wmsStockReservations).values({
                stockId: suggestedStock.stockId,
                // Whose bottles are promised: the owner a client sees as "reserved" (Index 3.0)
                ownerId: suggestedStock.ownerId,
                orderType: 'zoho',
                orderId: order.id,
                orderItemId: item.id,
                orderNumber: order.salesOrderNumber,
                lwin18: suggestedStock.lwin18,
                productName: suggestedStock.productName,
                quantityCases: take,
                status: 'active',
              });

              return take;
            });

        reservedCases += held;

        if (!sharesHeldCase && held + alreadyHeldCases < casesNeeded) {
          shortOnRelease.push(
            `${item.name} (${casesNeeded - held - alreadyHeldCases} of ${casesNeeded} cases)`,
          );
        }
      }
    }

    // A line split across bays adds lines the header did not count
    if (pickListItems.length !== itemsToRelease.length) {
      await db
        .update(wmsPickLists)
        .set({ totalItems: pickListItems.length, updatedAt: new Date() })
        .where(eq(wmsPickLists.id, pickList.id));
    }

    // Update sales order with pick list reference and status (skip 'approved')
    await db
      .update(zohoSalesOrders)
      .set({
        pickListId: pickList.id,
        status: 'picking',
        updatedAt: new Date(),
      })
      .where(eq(zohoSalesOrders.id, salesOrderId));

    /* The invoice carries the type: SO number + one owner tag, written for us */
    if (pickList) await tagInvoiceFromRelease(salesOrderId);

    // Tell #warehouse-activity a new list is out to the floor
    if (pickList) await announcePickList(pickList.id, 'released');
    if (pickList) await notePickListUpdate(pickList.id, 'released');

    return {
      success: true,
      pickList,
      items: pickListItems,
      unresolvedItems,
      reservedCases,
      shortOnRelease,
      /** True when this covers an amendment, not the whole order. */
      isTopUp,
      /** Picked beyond what the order now asks for — someone must walk it back. */
      overPicked: plan.overPicked,
      message:
        (isTopUp
          ? `Top-up for the ${plan.totalOutstandingBottles} bottles still owed. `
          : '') +
        (unresolvedItems.length > 0
          ? `Released to pick: ${pickListNumber} with ${pickListItems.length} items — ${unresolvedItems.length} could not be matched to stock and need checking: ${unresolvedItems.join(', ')}`
          : shortOnRelease.length > 0
            ? `Released to pick: ${pickListNumber} with ${pickListItems.length} items — ${reservedCases} cases held, short on: ${shortOnRelease.join(', ')}`
            : `Released to pick: ${pickListNumber} with ${pickListItems.length} items — ${reservedCases} cases held`),
    };
  });

export default adminReleaseToPick;
