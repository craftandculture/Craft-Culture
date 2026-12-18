import { TRPCError } from '@trpc/server';
import { and, eq, inArray, isNull } from 'drizzle-orm';

import advancePcoStockFromWarehouse from '@/app/_privateClientOrders/data/advancePcoStockFromWarehouse';
import noteBatchReady from '@/app/_warehouseUpdates/data/noteBatchReady';
import announceDispatch from '@/app/_wms/data/announceDispatch';
import db from '@/database/client';
import {
  privateClientOrderItems,
  privateClientOrders,
  wmsDispatchBatchOrders,
  wmsDispatchBatches,
  wmsPickLists,
  wmsStockMovements,
  zohoSalesOrderItems,
  zohoSalesOrders,
} from '@/database/schema';
import { wmsOperatorProcedure } from '@/lib/trpc/procedures';

import { updateBatchStatusSchema } from '../schemas/dispatchBatchSchema';
import generateMovementNumber from '../utils/generateMovementNumber';
import planDispatchMovements from '../utils/planDispatchMovements';

/**
 * Update dispatch batch status
 *
 * @example
 *   await trpcClient.wms.admin.dispatch.updateStatus.mutate({
 *     batchId: "uuid",
 *     status: "dispatched"
 *   });
 */
const adminUpdateBatchStatus = wmsOperatorProcedure
  .input(updateBatchStatusSchema)
  .mutation(async ({ input, ctx }) => {
    const { batchId, status, notes } = input;

    // Get batch
    const [batch] = await db
      .select()
      .from(wmsDispatchBatches)
      .where(eq(wmsDispatchBatches.id, batchId));

    if (!batch) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Dispatch batch not found',
      });
    }

    // Validate status transition
    const validTransitions: Record<string, string[]> = {
      draft: ['picking', 'staged'],
      picking: ['staged', 'draft'],
      staged: ['dispatched', 'picking'],
      dispatched: ['delivered'],
      delivered: [],
    };

    const currentStatus = batch.status ?? 'draft';
    if (!validTransitions[currentStatus]?.includes(status)) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: `Cannot transition from ${currentStatus} to ${status}`,
      });
    }

    // Build update data
    const updateData: Partial<typeof wmsDispatchBatches.$inferInsert> = {
      status,
      notes: notes ? (batch.notes ? `${batch.notes}\n${notes}` : notes) : batch.notes,
      updatedAt: new Date(),
    };

    // Set dispatch info if dispatching
    if (status === 'dispatched') {
      updateData.dispatchedAt = new Date();
      updateData.dispatchedBy = ctx.user.id;
    }

    // Set delivered info if delivered
    if (status === 'delivered') {
      updateData.deliveredAt = new Date();
    }

    // Update batch
    const [updated] = await db
      .update(wmsDispatchBatches)
      .set(updateData)
      // Only from the status just checked: a second tap found the batch already
      // moved on and wrote the dispatch movements a second time
      .where(
        and(
          eq(wmsDispatchBatches.id, batchId),
          batch.status === null
            ? isNull(wmsDispatchBatches.status)
            : eq(wmsDispatchBatches.status, batch.status),
        ),
      )
      .returning();

    if (!updated) {
      throw new TRPCError({
        code: 'CONFLICT',
        message: 'This batch was updated a moment ago. Refresh to see its status.',
      });
    }

    // Update order statuses based on batch status
    if (status === 'dispatched' || status === 'delivered') {
      // Get all order IDs in this batch
      const batchOrders = await db
        .select({
          orderId: wmsDispatchBatchOrders.orderId,
          orderNumber: wmsDispatchBatchOrders.orderNumber,
        })
        .from(wmsDispatchBatchOrders)
        .where(eq(wmsDispatchBatchOrders.batchId, batchId));

      const orderIds = batchOrders.map((o) => o.orderId);

      if (orderIds.length > 0) {
        // Update orders: dispatched → stock_in_transit, delivered → with_distributor
        const newOrderStatus =
          status === 'dispatched' ? 'stock_in_transit' : 'with_distributor';

        await db
          .update(privateClientOrders)
          .set({
            status: newOrderStatus,
            updatedAt: new Date(),
          })
          .where(inArray(privateClientOrders.id, orderIds));

        // Update Zoho orders (IDs that don't match Zoho rows are no-ops)
        const newZohoStatus =
          status === 'dispatched' ? 'dispatched' : 'delivered';

        await db
          .update(zohoSalesOrders)
          .set({
            status: newZohoStatus,
            updatedAt: new Date(),
          })
          .where(inArray(zohoSalesOrders.id, orderIds));

        // Create dispatch movement records for audit trail
        if (status === 'dispatched') {
          // Get line items from Zoho orders
          const zohoItems = await db
            .select({
              lwin18: zohoSalesOrderItems.lwin18,
              productName: zohoSalesOrderItems.name,
              quantity: zohoSalesOrderItems.quantity,
              orderId: zohoSalesOrderItems.salesOrderId,
            })
            .from(zohoSalesOrderItems)
            .where(inArray(zohoSalesOrderItems.salesOrderId, orderIds));

          // Get line items from PCO orders
          const pcoItems = await db
            .select({
              lwin18: privateClientOrderItems.lwin,
              productName: privateClientOrderItems.productName,
              quantity: privateClientOrderItems.quantity,
              orderId: privateClientOrderItems.orderId,
            })
            .from(privateClientOrderItems)
            .where(inArray(privateClientOrderItems.orderId, orderIds));

          // What was actually picked for these orders, with whose bottles they were
          const picks = await db
            .select({
              orderId: wmsStockMovements.orderId,
              lwin18: wmsStockMovements.lwin18,
              productName: wmsStockMovements.productName,
              quantityCases: wmsStockMovements.quantityCases,
              quantityBottles: wmsStockMovements.quantityBottles,
              fromOwnerId: wmsStockMovements.fromOwnerId,
              stockId: wmsStockMovements.stockId,
              performedAt: wmsStockMovements.performedAt,
            })
            .from(wmsStockMovements)
            .where(
              and(
                eq(wmsStockMovements.movementType, 'pick'),
                inArray(wmsStockMovements.orderId, orderIds),
              ),
            );

          // When each order's current pick list began: earlier picks belong to a deleted list
          const lists = await db
            .select({ orderId: wmsPickLists.orderId, createdAt: wmsPickLists.createdAt })
            .from(wmsPickLists)
            .where(inArray(wmsPickLists.orderId, orderIds));
          const pickListCreatedAt = new Map<string, Date>();
          for (const list of lists) {
            if (!list.orderId) continue;
            const seen = pickListCreatedAt.get(list.orderId);
            if (!seen || list.createdAt > seen) pickListCreatedAt.set(list.orderId, list.createdAt);
          }

          const movements = planDispatchMovements({
            orderIds,
            picks,
            lines: [...zohoItems, ...pcoItems],
            pickListCreatedAt,
          });

          // Build order number lookup
          const orderNumberMap = new Map(
            batchOrders.map((o) => [o.orderId, o.orderNumber]),
          );

          for (const movement of movements) {
            const movementNumber = await generateMovementNumber();
            await db.insert(wmsStockMovements).values({
              movementNumber,
              movementType: 'dispatch',
              lwin18: movement.lwin18,
              productName: movement.productName,
              quantityCases: movement.quantityCases,
              quantityBottles: movement.quantityBottles,
              fromOwnerId: movement.fromOwnerId,
              stockId: movement.stockId,
              orderId: movement.orderId,
              notes: `Batch ${batch.batchNumber} → ${batch.distributorName} (${orderNumberMap.get(movement.orderId) ?? ''})`,
              performedBy: ctx.user.id,
              performedAt: new Date(),
            });
          }
        }
      }
    }

    if (status === 'dispatched' || status === 'delivered') {
      const onBatch = await db
        .select({ orderId: wmsDispatchBatchOrders.orderId })
        .from(wmsDispatchBatchOrders)
        .where(eq(wmsDispatchBatchOrders.batchId, batchId));
      await advancePcoStockFromWarehouse({
        orderIds: onBatch.map((row) => row.orderId),
        // Delivered here means it reached the distributor, never the client
        stage: status === 'delivered' ? 'arrived' : 'dispatched',
        userId: ctx.user.id,
        source: status === 'delivered' ? `${batch.batchNumber} arrived at the distributor` : `Dispatched on ${batch.batchNumber}`,
      });
    }

    if (status === 'dispatched' || status === 'delivered') {
      await announceDispatch(batchId, status);
    }

    // The distributor hears once, when the batch is staged or, if it skipped staging, dispatched
    if (status === 'staged' || status === 'dispatched') {
      await noteBatchReady(batchId, status);
    }

    return {
      success: true,
      batch: updated,
      message: `Batch status updated to ${status}`,
    };
  });

export default adminUpdateBatchStatus;
