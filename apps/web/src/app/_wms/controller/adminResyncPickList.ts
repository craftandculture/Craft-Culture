/**
 * Re-sync a pick list to its Zoho sales order
 *
 * When a released order is edited in Zoho (`soModifiedAfterRelease`), the pick
 * list snapshot goes stale. This rebuilds the UNPICKED portion of the pick to
 * match the current order — preserving every line already picked — then clears
 * the order's modified flag. A line already picked but since removed from the
 * order is kept and flagged for a supervisor to verify rather than deleted.
 */

import { TRPCError } from '@trpc/server';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';

import getOwnerDeliveryOwners from '@/app/_cellar/data/getOwnerDeliveryOwners';
import db from '@/database/client';
import {
  wmsPickListItems,
  wmsPickLists,
  zohoSalesOrderItems,
  zohoSalesOrders,
} from '@/database/schema';
import { wmsOperatorProcedure } from '@/lib/trpc/procedures';
import { isZohoConfigured } from '@/lib/zoho/client';
import { getSalesOrder } from '@/lib/zoho/salesOrders';

import getOrderStockOwner from '../data/getOrderStockOwner';
import { moveHoldsToOrderOwner } from '../utils/holdStockForSalesOrder';
import parseSkuPack from '../utils/parseSkuPack';
import planHeldPicks from '../utils/planHeldPicks';
import readOrderedPack from '../utils/readOrderedPack';
import reconcileZohoSalesOrderItems from '../utils/reconcileZohoSalesOrderItems';
import resolvePickQuantities from '../utils/resolvePickQuantities';
import resolvePickStock from '../utils/resolvePickStock';

/**
 * Convert a raw 18-digit SKU to dashed LWIN18, matching pick-list creation.
 *
 * @example
 *   formatSkuAsLwin18('100805220210600750') // '1008052-2021-06-00750'
 */
const formatSkuAsLwin18 = (sku: string) => {
  const digits = sku.replace(/\D/g, '');
  if (digits.length !== 18) return sku;
  return `${digits.slice(0, 7)}-${digits.slice(7, 11)}-${digits.slice(11, 13)}-${digits.slice(13)}`;
};

const adminResyncPickList = wmsOperatorProcedure
  .input(z.object({ pickListId: z.string().uuid() }))
  .mutation(async ({ input }) => {
    const { pickListId } = input;

    const [pickList] = await db
      .select()
      .from(wmsPickLists)
      .where(eq(wmsPickLists.id, pickListId));

    if (!pickList) {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'Pick list not found' });
    }

    const [order] = await db
      .select()
      .from(zohoSalesOrders)
      .where(eq(zohoSalesOrders.id, pickList.orderId));

    if (!order) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Linked sales order not found',
      });
    }

    /*
      Take the order's CURRENT lines from Zoho before rebuilding.

      The background sync deliberately leaves a released order's lines alone —
      it only refreshes the header and raises the "changed in Zoho" flag — so
      the stored lines are the ones from release day. Rebuilding from them
      meant a Re-sync after removing an out-of-stock line in Zoho rebuilt the
      very same pick (SO-00150 / PL-2026-0077, 30 Sep): "nothing happened".
      This is the explicit operator action that is allowed to move the lines,
      and picked lines are preserved below regardless. If Zoho can't be
      reached, fall back to the stored lines rather than block the pick.
    */
    if (isZohoConfigured() && order.zohoSalesOrderId) {
      try {
        const fullOrder = await getSalesOrder(order.zohoSalesOrderId);
        if (fullOrder.line_items && fullOrder.line_items.length > 0) {
          await reconcileZohoSalesOrderItems({
            orderId: order.id,
            zohoLineItems: fullOrder.line_items,
            db,
          });
        }
      } catch (error) {
        console.error('Re-sync: could not refresh lines from Zoho', {
          orderNumber: order.salesOrderNumber,
          error,
        });
      }
    }

    /*
      A consignment order is its owner's wine. Holds taken from another owner's
      rows move to the owner's own first, so the rebuilt lines and the holds
      point at the same cases.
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

    const orderItems = await db
      .select()
      .from(zohoSalesOrderItems)
      .where(eq(zohoSalesOrderItems.salesOrderId, order.id));

    const existingItems = await db
      .select()
      .from(wmsPickListItems)
      .where(eq(wmsPickListItems.pickListId, pickListId));

    // Preserve every line with physical progress; the rest is regenerated.
    const pickedItems = existingItems.filter(
      (i) => i.isPicked || (i.pickedQuantity ?? 0) > 0,
    );
    const unpickedItems = existingItems.filter(
      (i) => !i.isPicked && (i.pickedQuantity ?? 0) === 0,
    );

    // Bottles already picked per WINE — keyed pack-agnostically and counted in
    // bottles, because neither the code nor the unit is stable across a rebuild.
    // A bottle picked from a 6-pack is recorded against `…-06-…`, while the
    // rebuilt line resolves to the singles row `…-01-…`; keying on the exact
    // code made the two look like different wines and the line was added again,
    // so an operator saw every remaining wine twice.
    const wineKey = (lwin18: string | null | undefined) => {
      const parts = String(lwin18 ?? '').split('-');
      return parts.length === 4
        ? `${parts[0]}-${parts[1]}-${parts[3]}`
        : String(lwin18 ?? '');
    };
    const packOfCode = (lwin18: string | null | undefined) =>
      parseSkuPack(lwin18)?.pack ?? 1;

    const pickedBottlesByWine = new Map<string, number>();
    for (const p of pickedItems) {
      // A bottle pick records bottles in pickedQuantity; a case pick records
      // cases, which are worth `pack` bottles each.
      const bottles =
        p.quantityBottles != null
          ? (p.pickedQuantity ?? p.quantityBottles)
          : (p.pickedQuantity ?? p.quantityCases) * packOfCode(p.lwin18);
      const key = wineKey(p.lwin18);
      pickedBottlesByWine.set(key, (pickedBottlesByWine.get(key) ?? 0) + bottles);
    }

    const result = await db.transaction(async (tx) => {
      // Serialise with picks on this list while it is rebuilt
      await tx
        .select({ id: wmsPickLists.id })
        .from(wmsPickLists)
        .where(eq(wmsPickLists.id, pickListId))
        .for('update');

      /*
        Drop exactly the lines read as untouched — they are rebuilt from the
        live order below. The old delete took every line not marked picked,
        including one partly picked (counted as preserved above, then deleted),
        so its bottles were lost from the list while they had left the shelf.
        If a line was picked since it was read, stop rather than guess.
      */
      if (unpickedItems.length > 0) {
        const deleted = await tx
          .delete(wmsPickListItems)
          .where(
            and(
              eq(wmsPickListItems.pickListId, pickListId),
              inArray(
                wmsPickListItems.id,
                unpickedItems.map((item) => item.id),
              ),
              sql`${wmsPickListItems.isPicked} IS NOT TRUE`,
              sql`COALESCE(${wmsPickListItems.pickedQuantity}, 0) = 0`,
            ),
          )
          .returning({ id: wmsPickListItems.id });

        if (deleted.length !== unpickedItems.length) {
          throw new TRPCError({
            code: 'CONFLICT',
            message: 'A line on this list was picked while it was re-syncing. Try the re-sync again.',
          });
        }
      }

      let added = 0;
      const orderLwins = new Set<string>();
      // A member's own delivery comes only from their own bottles
      const ownDelivery = (await getOwnerDeliveryOwners([pickList.orderId])).get(
        pickList.orderId ?? '',
      );

      // Held cases already split onto earlier lines, by stock row
      const heldUsed = new Map<string, number>();

      for (const item of orderItems) {
        const resolvedLwin18 = item.lwin18
          ? item.lwin18
          : item.sku
            ? formatSkuAsLwin18(item.sku)
            : '';
        orderLwins.add(resolvedLwin18);

        // Compare like with like: everything in bottles, then back to the
        // ordered pack for the line we write.
        const orderedPack = readOrderedPack(
          item.sku ?? resolvedLwin18,
          item.description,
        );
        // A Bottle line's quantity is already bottles. Release reads the unit
        // the same way; counting every line as cases rebuilt a short-picked
        // bottle line at the wrong count and let it claim another line's case.
        const isBottleUnit = /^bottle/i.test((item.unit ?? '').trim());
        const orderedBottles = isBottleUnit
          ? item.quantity
          : item.quantity * orderedPack;
        /*
          Picked bottles are used up by the line they cover. Read without being
          taken off, the six-packs already picked counted against every line of
          the same wine, and a second line (three singles beside two six-packs)
          was dropped from the list and shipped short.
        */
        const key = wineKey(resolvedLwin18);
        const alreadyPicked = pickedBottlesByWine.get(key) ?? 0;
        const consumed = Math.min(alreadyPicked, orderedBottles);
        pickedBottlesByWine.set(key, alreadyPicked - consumed);
        const remainingBottles = orderedBottles - consumed;
        if (remainingBottles <= 0) continue;
        // Back in the line's own unit, which is how resolvePickQuantities reads it
        const remaining = isBottleUnit
          ? remainingBottles
          : Math.ceil(remainingBottles / orderedPack);

        // Held in two bays: one line per bay, lower first (see planHeldPicks)
        const heldPlan = isBottleUnit
          ? null
          : await planHeldPicks({
              orderId: order.id,
              lwin18: resolvedLwin18,
              casesNeeded: remaining,
              orderedPack,
              used: heldUsed,
              db: tx,
            });
        if (heldPlan) {
          for (const bay of heldPlan) {
            await tx.insert(wmsPickListItems).values({
              pickListId,
              lwin18: bay.lwin18,
              productName: item.name,
              quantityCases: bay.cases,
              quantityBottles: null,
              suggestedLocationId: bay.locationId,
              suggestedStockId: bay.stockId,
              notes: `Split: ${heldPlan.map((b) => `${b.locationCode} × ${b.cases}`).join(', ')}`,
            });
            added++;
          }
          continue;
        }

        // Pack-agnostic, in-stock-only match by LWIN7+vintage (safe name
        // fallback) — never pins an empty pack or a lookalike cuvée.
        const suggestedStock = await resolvePickStock({
          ownerId: ownDelivery?.ownerId,
          saleOwnerId: saleOwner?.ownerId,
          lwin18: resolvedLwin18,
          productName: item.name,
          neededCases: remaining,
          orderId: order.id,
          db: tx,
        });

        const quantities = resolvePickQuantities({
          quantity: remaining,
          unit: item.unit,
          description: item.description,
          sku: item.sku ?? resolvedLwin18,
          stockCaseConfig: suggestedStock?.caseConfig,
        });

        await tx.insert(wmsPickListItems).values({
          pickListId,
          lwin18: suggestedStock?.lwin18 ?? resolvedLwin18,
          productName: item.name,
          quantityCases: quantities.casesNeeded,
          quantityBottles: quantities.quantityBottles,
          suggestedLocationId: suggestedStock?.locationId ?? null,
          suggestedStockId: suggestedStock?.stockId ?? null,
          notes: suggestedStock
            ? suggestedStock.matchedBy === 'name'
              ? 'VERIFY: matched by name (no LWIN match) — confirm the wine'
              : null
            : 'UNRESOLVED: no matching stock at re-sync — check wine/vintage',
        });
        added++;
      }

      // Flag any already-picked line the order no longer contains.
      let orphanedPicked = 0;
      const orderWines = new Set([...orderLwins].map(wineKey));
      for (const p of pickedItems) {
        if (!orderWines.has(wineKey(p.lwin18))) {
          await tx
            .update(wmsPickListItems)
            .set({
              notes:
                'REVIEW: line removed from the order in Zoho after it was picked',
              updatedAt: new Date(),
            })
            .where(eq(wmsPickListItems.id, p.id));
          orphanedPicked++;
        }
      }

      // Refresh pick-list totals and clear the order's modified flag.
      const finalItems = await tx
        .select({ id: wmsPickListItems.id })
        .from(wmsPickListItems)
        .where(eq(wmsPickListItems.pickListId, pickListId));

      await tx
        .update(wmsPickLists)
        .set({ totalItems: finalItems.length, updatedAt: new Date() })
        .where(eq(wmsPickLists.id, pickListId));

      await tx
        .update(zohoSalesOrders)
        .set({
          soModifiedAfterRelease: false,
          soModifiedAt: null,
          updatedAt: new Date(),
        })
        .where(eq(zohoSalesOrders.id, order.id));

      return {
        added,
        preservedPicked: pickedItems.length,
        removedUnpicked: unpickedItems.length,
        orphanedPicked,
      };
    });

    return {
      success: true,
      ...result,
      message: `Pick list re-synced — ${result.added} line(s) regenerated, ${result.preservedPicked} already-picked line(s) preserved`,
    };
  });

export default adminResyncPickList;
