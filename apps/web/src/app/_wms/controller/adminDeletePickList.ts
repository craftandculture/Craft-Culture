/**
 * Delete a Pick List
 *
 * Deletes a pick list and its items. Also resets the associated
 * Zoho sales order status back to 'synced' so it can be re-released.
 */

import { TRPCError } from '@trpc/server';
import { and, eq, or, sql } from 'drizzle-orm';
import { z } from 'zod';

import notePickListUpdate from '@/app/_warehouseUpdates/data/notePickListUpdate';
import announcePickList from '@/app/_wms/data/announcePickList';
import db from '@/database/client';
import { wmsPickListItems, wmsPickLists, zohoSalesOrders } from '@/database/schema';
import { wmsOperatorProcedure } from '@/lib/trpc/procedures';

import releaseStockReservations from '../utils/releaseStockReservations';

const adminDeletePickList = wmsOperatorProcedure
  .input(z.object({ pickListId: z.string().uuid() }))
  .mutation(async ({ input }) => {
    const { pickListId } = input;

    // Get the pick list
    const [pickList] = await db
      .select()
      .from(wmsPickLists)
      .where(eq(wmsPickLists.id, pickListId));

    if (!pickList) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Pick list not found',
      });
    }

    // Don't allow deleting completed pick lists
    if (pickList.status === 'completed') {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Cannot delete a completed pick list',
      });
    }

    /*
      Never once anything is picked. The picked cases are off the shelf, the
      delete would drop the lines that record them, and re-releasing counts
      what is owed from the lines that remain, so the whole order would be
      sent for again and taken off the shelf a second time.
    */
    const [picked] = await db
      .select({ id: wmsPickListItems.id })
      .from(wmsPickListItems)
      .where(
        and(
          eq(wmsPickListItems.pickListId, pickListId),
          or(
            sql`${wmsPickListItems.isPicked} IS TRUE`,
            sql`COALESCE(${wmsPickListItems.pickedQuantity}, 0) > 0`,
          ),
        ),
      )
      .limit(1);

    if (picked) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message:
          'Some of this list is already picked, so it cannot be deleted. Finish it, ship the rest short, or ask the office to re-sync it.',
      });
    }

    /*
      Hand the held cases back before the pick list goes.

      Releasing to pick reserves the stock it promises — reservedCases up,
      availableCases down. Deleting the list without undoing that stranded the
      hold forever: the order went back to 'synced' and could be re-released,
      taking a second hold on the same wine, while the first was left with
      nothing pointing at it. Repeat that a few times and the shelf reads "Out"
      with cases physically in the bay, which is exactly what we were seeing.

      Only ever releases what this order still actively holds, so cases already
      converted to a pick are untouched.
    */
    if (pickList.orderId) {
      // A list can be for a Zoho order or a PCO; release whichever it holds
      for (const orderType of ['zoho', 'pco'] as const) {
        await releaseStockReservations({
          orderId: pickList.orderId,
          orderType,
          reason: `Pick list ${pickList.pickListNumber} deleted`,
          db,
        });
      }
    }

    // IMPORTANT: Clear FK reference FIRST before deleting pick list
    // Reset the Zoho sales order if linked
    if (pickList.orderId) {
      await db
        .update(zohoSalesOrders)
        .set({
          pickListId: null,
          status: 'synced',
          updatedAt: new Date(),
        })
        .where(eq(zohoSalesOrders.id, pickList.orderId));
    }

    // Tell #warehouse-activity before the lines are gone
    await announcePickList(pickListId, 'cancelled');
    await notePickListUpdate(pickListId, 'cancelled');

    // Delete pick list items
    await db
      .delete(wmsPickListItems)
      .where(eq(wmsPickListItems.pickListId, pickListId));

    // Delete the pick list
    await db.delete(wmsPickLists).where(eq(wmsPickLists.id, pickListId));

    return {
      success: true,
      message: `Pick list ${pickList.pickListNumber} deleted`,
    };
  });

export default adminDeletePickList;
