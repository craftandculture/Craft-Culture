import { TRPCError } from '@trpc/server';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';

import db from '@/database/client';
import {
  wmsCaseLabels,
  wmsLocations,
  wmsPickListItems,
  wmsPickLists,
  wmsStock,
  wmsStockMovements,
} from '@/database/schema';
import { wmsOperatorProcedure } from '@/lib/trpc/procedures';

import { transferStockSchema } from '../schemas/transferSchema';
import findStockMergeRow from '../utils/findStockMergeRow';
import generateMovementNumber from '../utils/generateMovementNumber';
import refuseRepeatedAction from '../utils/refuseRepeatedAction';

/**
 * Transfer stock (multiple cases) between locations
 * Used when moving stock from one bin to another
 *
 * @example
 *   await trpcClient.wms.admin.operations.transferStock.mutate({
 *     stockId: "uuid",
 *     quantityCases: 5,
 *     toLocationId: "uuid"
 *   });
 */
const adminTransferStock = wmsOperatorProcedure
  .input(transferStockSchema)
  .mutation(async ({ input, ctx }) => {
    const { stockId, quantityCases, toLocationId, notes, idempotencyKey } = input;

    /*
      One transaction, with the source row locked. A double tap or two scanners
      moving the same row used to read the same quantity, both write an
      absolute "new" figure, and create the cases at the destination twice.
    */
    const outcome = await db.transaction(async (tx) => {
      await refuseRepeatedAction(tx, idempotencyKey);

      // 1. Get the source stock record
      const [sourceStock] = await tx
        .select()
        .from(wmsStock)
        .where(eq(wmsStock.id, stockId))
        .for('update');

      if (!sourceStock) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'Stock record not found',
        });
      }

      // 2. Validate quantity
      if (quantityCases > sourceStock.availableCases) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: `Only ${sourceStock.availableCases} cases available to transfer (${sourceStock.reservedCases} reserved)`,
        });
      }

      // 3. Get source location
      const [fromLocation] = await tx
        .select()
        .from(wmsLocations)
        .where(eq(wmsLocations.id, sourceStock.locationId));

      if (!fromLocation) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'Source location not found',
        });
      }

      // 4. Validate destination location
      const [toLocation] = await tx
        .select()
        .from(wmsLocations)
        .where(eq(wmsLocations.id, toLocationId));

      if (!toLocation) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'Destination location not found',
        });
      }

      if (!toLocation.isActive) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Destination location is not active',
        });
      }

      // 5. Check if transferring to same location
      if (sourceStock.locationId === toLocationId) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Stock is already at this location',
        });
      }

      // 6. Update source stock (decrease quantity)
      const newSourceQuantity = sourceStock.quantityCases - quantityCases;

      const decremented = await tx
        .update(wmsStock)
        .set({
          quantityCases: sql`${wmsStock.quantityCases} - ${quantityCases}`,
          availableCases: sql`${wmsStock.availableCases} - ${quantityCases}`,
          updatedAt: new Date(),
        })
        .where(and(eq(wmsStock.id, stockId), sql`${wmsStock.availableCases} >= ${quantityCases}`))
        .returning({ id: wmsStock.id });

      if (decremented.length === 0) {
        throw new TRPCError({
          code: 'CONFLICT',
          message: 'This stock changed while the move was being made. Refresh and try again.',
        });
      }

      // 7. The destination row these cases may join (same wine, owner, shipment, hold)
      const existingDestStock = await findStockMergeRow(tx, {
        lwin18: sourceStock.lwin18,
        locationId: toLocationId,
        ownerId: sourceStock.ownerId,
        shipmentId: sourceStock.shipmentId,
        notForSale: sourceStock.notForSale,
        pickOnly: sourceStock.pickOnly,
      });

      let destStockId: string;

      if (existingDestStock) {
        // Update existing stock record
        await tx
          .update(wmsStock)
          .set({
            quantityCases: sql`${wmsStock.quantityCases} + ${quantityCases}`,
            availableCases: sql`${wmsStock.availableCases} + ${quantityCases}`,
            updatedAt: new Date(),
          })
          .where(eq(wmsStock.id, existingDestStock.id));
        destStockId = existingDestStock.id;
      } else {
        // Create new stock record at destination
        const [newStock] = await tx
          .insert(wmsStock)
          .values({
            locationId: toLocationId,
            ownerId: sourceStock.ownerId,
            ownerName: sourceStock.ownerName,
            lwin18: sourceStock.lwin18,
            supplierSku: sourceStock.supplierSku,
            productName: sourceStock.productName,
            producer: sourceStock.producer,
            vintage: sourceStock.vintage,
            bottleSize: sourceStock.bottleSize,
            caseConfig: sourceStock.caseConfig,
            quantityCases,
            reservedCases: 0,
            availableCases: quantityCases,
            lotNumber: sourceStock.lotNumber,
            receivedAt: sourceStock.receivedAt,
            shipmentId: sourceStock.shipmentId,
            // The customs trail travels with the cases
            reExportBoeNumber: sourceStock.reExportBoeNumber,
            salesArrangement: sourceStock.salesArrangement,
            // Moving wine to another bay does not make it ours to sell.
            notForSale: sourceStock.notForSale,
            pickOnly: sourceStock.pickOnly,
            consignmentCommissionPercent: sourceStock.consignmentCommissionPercent,
            category: sourceStock.category,
            expiryDate: sourceStock.expiryDate,
            isPerishable: sourceStock.isPerishable,
          })
          .returning();

        if (!newStock) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Could not create the stock row at the destination" });
      destStockId = newStock.id;
      }

      // 8. Update case labels for this product/lot to the new location
      // This updates up to quantityCases labels
      const casesToUpdate = await tx
        .select()
        .from(wmsCaseLabels)
        .where(
          and(
            eq(wmsCaseLabels.currentLocationId, sourceStock.locationId),
            eq(wmsCaseLabels.lwin18, sourceStock.lwin18),
            sourceStock.lotNumber === null
              ? isNull(wmsCaseLabels.lotNumber)
              : eq(wmsCaseLabels.lotNumber, sourceStock.lotNumber),
            eq(wmsCaseLabels.isActive, true),
          ),
        )
        .limit(quantityCases);

      const updatedBarcodes: string[] = [];
      for (const caseLabel of casesToUpdate) {
        await tx
          .update(wmsCaseLabels)
          .set({
            currentLocationId: toLocationId,
            updatedAt: new Date(),
          })
          .where(eq(wmsCaseLabels.id, caseLabel.id));
        updatedBarcodes.push(caseLabel.barcode);
      }

      // 9. Update pending pick list items that reference the old location
      const pendingPickItems = await tx
        .select({ id: wmsPickListItems.id })
        .from(wmsPickListItems)
        .innerJoin(wmsPickLists, eq(wmsPickLists.id, wmsPickListItems.pickListId))
        .where(
          and(
            eq(wmsPickListItems.lwin18, sourceStock.lwin18),
            eq(wmsPickListItems.suggestedLocationId, sourceStock.locationId),
            /*
              Only lines pointing at THIS row, and only once the row is empty.
              A line with no stock row (or another owner's) was matched by wine
              alone, and re-pointing it here hands it this owner's cases.
            */
            eq(wmsPickListItems.suggestedStockId, stockId),
            eq(wmsPickListItems.isPicked, false),
            inArray(wmsPickLists.status, ['pending', 'in_progress']),
          ),
        );

      for (const item of newSourceQuantity > 0 ? [] : pendingPickItems) {
        await tx
          .update(wmsPickListItems)
          .set({
            suggestedLocationId: toLocationId,
            suggestedStockId: destStockId,
            updatedAt: new Date(),
          })
          .where(eq(wmsPickListItems.id, item.id));
      }

      // 10. Create movement record
      const movementNumber = await generateMovementNumber(tx);
      await tx.insert(wmsStockMovements).values({
        movementNumber,
        movementType: 'transfer',
        lwin18: sourceStock.lwin18,
        productName: sourceStock.productName,
        quantityCases,
        fromLocationId: sourceStock.locationId,
        toLocationId,
        lotNumber: sourceStock.lotNumber,
        shipmentId: sourceStock.shipmentId,
        scannedBarcodes: updatedBarcodes,
        notes: notes ?? `Transfer from ${fromLocation.locationCode} to ${toLocation.locationCode}`,
        performedBy: ctx.user.id,
        performedAt: new Date(),
        // Whose wine, and the row it now sits on, so the owner's ledger sees the move
        fromOwnerId: sourceStock.ownerId,
        toOwnerId: sourceStock.ownerId,
        stockId: destStockId,
        idempotencyKey: idempotencyKey ? `${idempotencyKey}:0` : null,
      });

      return {
        fromLocation,
        toLocation,
        sourceStock,
        newSourceQuantity,
        destStockId,
        movementNumber,
      };
    });

    const { fromLocation, toLocation, sourceStock, newSourceQuantity, destStockId, movementNumber } =
      outcome;

    return {
      success: true,
      quantityCases,
      fromLocation: {
        id: fromLocation.id,
        locationCode: fromLocation.locationCode,
      },
      toLocation: {
        id: toLocation.id,
        locationCode: toLocation.locationCode,
      },
      productName: sourceStock.productName,
      movementNumber,
      destStockId,
      sourceStockId: newSourceQuantity > 0 ? stockId : null,
      sourceRemaining: newSourceQuantity,
    };
  });

export default adminTransferStock;
