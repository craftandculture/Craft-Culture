import { TRPCError } from '@trpc/server';
import { and, eq, isNull, sql } from 'drizzle-orm';

import db from '@/database/client';
import {
  wmsCaseLabels,
  wmsRepacks,
  wmsStock,
  wmsStockMovements,
} from '@/database/schema';
import { wmsOperatorProcedure } from '@/lib/trpc/procedures';

import { repackByStockSchema } from '../schemas/repackSchema';
import findStockMergeRow from '../utils/findStockMergeRow';
import generateCaseLabelBarcode from '../utils/generateCaseLabelBarcode';
import generateMovementNumber from '../utils/generateMovementNumber';
import generateRepackNumber from '../utils/generateRepackNumber';
import refuseRepeatedAction from '../utils/refuseRepeatedAction';

type Tx = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The source row changed between the check and the write (a second tap) */
const repackRaced = () =>
  new TRPCError({
    code: 'CONFLICT',
    message: 'This stock changed while the repack was being made. Refresh and try again.',
  });

/**
 * Build an LWIN18 by replacing the case config portion
 * LWIN-18 format: LWIN11-VINTAGE-CASECONFIG-BOTTLESIZE
 */
const buildLwin18WithConfig = (sourceLwin18: string, newConfig: number) => {
  const parts = sourceLwin18.split('-');
  return `${parts.slice(0, -2).join('-')}-${newConfig.toString().padStart(2, '0')}-${parts[parts.length - 1]}`;
};

/**
 * Strip existing (Nx) suffix from product name before appending a new one
 */
const stripPackSuffix = (name: string) =>
  name.replace(/ \(\d+x\)$/, '').replace(/ \(\d+ Pack\)$/, '');

/**
 * Find or create a stock record at a location for a given LWIN18/owner/lot
 */
const findOrCreateStock = async (
  tx: Tx,
  targetLwin18: string,
  targetProductName: string,
  targetCaseConfig: number,
  targetQuantityCases: number,
  targetLocationId: string,
  sourceStock: {
    ownerId: string;
    ownerName: string | null;
    producer: string | null;
    vintage: number | null;
    bottleSize: string | null;
    lotNumber: string | null;
    receivedAt: Date | null;
    shipmentId: string | null;
    salesArrangement: string | null;
    notForSale: boolean;
    pickOnly: boolean;
    consignmentCommissionPercent: number | null;
    category: string | null;
    expiryDate: Date | null;
    isPerishable: boolean | null;
    reExportBoeNumber: string | null;
  },
) => {
  // Same wine, bay, owner, shipment and hold only (see findStockMergeRow)
  const existing = await findStockMergeRow(tx, {
    lwin18: targetLwin18,
    locationId: targetLocationId,
    ownerId: sourceStock.ownerId,
    shipmentId: sourceStock.shipmentId,
    notForSale: sourceStock.notForSale,
    pickOnly: sourceStock.pickOnly,
  });

  if (existing) {
    await tx
      .update(wmsStock)
      .set({
        quantityCases: sql`${wmsStock.quantityCases} + ${targetQuantityCases}`,
        availableCases: sql`${wmsStock.availableCases} + ${targetQuantityCases}`,
        // Carry the Re-Export BOE across the repack; keep the existing one if set.
        reExportBoeNumber:
          existing.reExportBoeNumber ?? sourceStock.reExportBoeNumber,
        updatedAt: new Date(),
      })
      .where(eq(wmsStock.id, existing.id));
    return existing.id;
  }

  const [newStock] = await tx
    .insert(wmsStock)
    .values({
      locationId: targetLocationId,
      ownerId: sourceStock.ownerId,
      ownerName: sourceStock.ownerName,
      lwin18: targetLwin18,
      productName: targetProductName,
      producer: sourceStock.producer,
      vintage: sourceStock.vintage,
      bottleSize: sourceStock.bottleSize,
      caseConfig: targetCaseConfig,
      quantityCases: targetQuantityCases,
      reservedCases: 0,
      availableCases: targetQuantityCases,
      lotNumber: sourceStock.lotNumber,
      receivedAt: sourceStock.receivedAt,
      shipmentId: sourceStock.shipmentId,
      salesArrangement: sourceStock.salesArrangement,
      // Repacking wine does not make it ours to sell.
      notForSale: sourceStock.notForSale,
      pickOnly: sourceStock.pickOnly,
      consignmentCommissionPercent: sourceStock.consignmentCommissionPercent,
      category: sourceStock.category,
      expiryDate: sourceStock.expiryDate,
      isPerishable: sourceStock.isPerishable,
      // Carry the Re-Export BOE onto the repacked stock for customs traceability.
      reExportBoeNumber: sourceStock.reExportBoeNumber,
    })
    .returning();
  return newStock.id;
};

/**
 * Create case labels for a target LWIN18
 */
const createCaseLabels = async (
  tx: Tx,
  targetLwin18: string,
  targetProductName: string,
  count: number,
  targetLocationId: string,
  lotNumber: string | null,
  shipmentId: string | null,
) => {
  const labels: Array<{ id: string; barcode: string }> = [];
  const existingLabelsCount = await tx
    .select({ count: wmsCaseLabels.id })
    .from(wmsCaseLabels)
    .where(eq(wmsCaseLabels.lwin18, targetLwin18));

  let sequence = existingLabelsCount.length + 1;

  for (let i = 0; i < count; i++) {
    const barcode = generateCaseLabelBarcode(targetLwin18, sequence);
    sequence++;

    const [newLabel] = await tx
      .insert(wmsCaseLabels)
      .values({
        barcode,
        lwin18: targetLwin18,
        productName: targetProductName,
        lotNumber,
        shipmentId,
        currentLocationId: targetLocationId,
        isActive: true,
      })
      .returning();

    labels.push({ id: newLabel.id, barcode: newLabel.barcode });
  }

  return labels;
};

/**
 * Repack stock from one case configuration to another
 *
 * Supports two modes:
 * - **even**: 1× 12-pack → 2× 6-pack (bottles divide evenly)
 * - **uneven**: 1× 6-pack → 1× 2-pack + 1× 4-pack (remove N bottles)
 *
 * All DB writes run inside a transaction to prevent partial state.
 * Number generators (repack/movement) run BEFORE the transaction to avoid
 * deadlocking the postgres connection pool on Neon serverless.
 */
const adminRepack = wmsOperatorProcedure
  .input(repackByStockSchema)
  .mutation(async ({ input, ctx }) => {
    const { stockId, sourceQuantityCases, destinationLocationId, notes } = input;

    // 1. Get the source stock record (outside transaction for validation)
    const [sourceStock] = await db.select().from(wmsStock).where(eq(wmsStock.id, stockId));

    if (!sourceStock) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Stock record not found',
      });
    }

    // 2. Validate quantity
    if (sourceQuantityCases > sourceStock.availableCases) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: `Only ${sourceStock.availableCases} cases available to repack`,
      });
    }

    const sourceCaseConfig = sourceStock.caseConfig ?? 12;
    const targetLocationId = destinationLocationId ?? sourceStock.locationId;
    const bottleSize = sourceStock.bottleSize ?? '75cl';
    const baseName = stripPackSuffix(sourceStock.productName);

    if (input.mode === 'even' || input.mode === 'combine') {
      // ─── EVEN SPLIT / COMBINE ───
      // Both conserve bottles (total in = total out). `even` builds smaller
      // packs from one larger case; `combine` builds one larger pack from
      // several smaller cases (e.g. 3× single bottle → 1×3-pack).
      const isCombine = input.mode === 'combine';
      const { targetCaseConfig } = input;
      const totalBottles = sourceQuantityCases * sourceCaseConfig;

      if (totalBottles % targetCaseConfig !== 0) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: `Cannot evenly divide ${totalBottles} bottles into ${targetCaseConfig}-packs`,
        });
      }

      if (isCombine && targetCaseConfig <= sourceCaseConfig) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Combine target must be larger than the source pack',
        });
      }

      if (!isCombine && targetCaseConfig >= sourceCaseConfig) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Target case config must be smaller than source',
        });
      }

      const targetQuantityCases = totalBottles / targetCaseConfig;
      const targetLwin18 = buildLwin18WithConfig(sourceStock.lwin18, targetCaseConfig);
      const targetProductName = `${baseName} (${targetCaseConfig}x)`;

      // Pre-generate numbers BEFORE transaction (avoids connection pool deadlock)
      // Use offsets so concurrent calls don't get the same sequence number
      const repackNumber = await generateRepackNumber();
      const movementNumberOut = await generateMovementNumber();
      const movementNumberIn = await generateMovementNumber();

      return await db.transaction(async (tx) => {
        await refuseRepeatedAction(tx, input.idempotencyKey);

        // Decrease source stock

        await tx
          .update(wmsStock)
          .set({
            // Relative, and only if the cases are still there: a double tap
            // used to write the same absolute figure twice and create the
            // target cases twice.
            quantityCases: sql`${wmsStock.quantityCases} - ${sourceQuantityCases}`,
            availableCases: sql`${wmsStock.availableCases} - ${sourceQuantityCases}`,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(wmsStock.id, stockId),
              sql`${wmsStock.availableCases} >= ${sourceQuantityCases}`,
            ),
          )
          .returning({ id: wmsStock.id })
          .then((rows) => {
            if (rows.length === 0) throw repackRaced();
            return rows;
          });

        // Create or update target stock
        const targetStockId = await findOrCreateStock(
          tx,
          targetLwin18,
          targetProductName,
          targetCaseConfig,
          targetQuantityCases,
          targetLocationId,
          sourceStock,
        );

        // Deactivate source case labels
        const sourceLabels = await tx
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
          .limit(sourceQuantityCases);

        const deactivatedBarcodes: string[] = [];
        for (const label of sourceLabels) {
          await tx
            .update(wmsCaseLabels)
            .set({ isActive: false, updatedAt: new Date() })
            .where(eq(wmsCaseLabels.id, label.id));
          deactivatedBarcodes.push(label.barcode);
        }

        // Create new case labels
        const newCaseLabels = await createCaseLabels(
          tx,
          targetLwin18,
          targetProductName,
          targetQuantityCases,
          targetLocationId,
          sourceStock.lotNumber,
          sourceStock.shipmentId,
        );

        // Create repack record
        const [repack] = await tx
          .insert(wmsRepacks)
          .values({
            repackNumber,
            sourceLwin18: sourceStock.lwin18,
            sourceProductName: sourceStock.productName,
            sourceCaseConfig,
            sourceQuantityCases,
            sourceStockId: stockId,
            targetLwin18,
            targetProductName,
            targetCaseConfig,
            targetQuantityCases,
            targetStockId,
            locationId: sourceStock.locationId,
            ownerId: sourceStock.ownerId,
            performedBy: ctx.user.id,
            performedAt: new Date(),
            notes,
          })
          .returning({ id: wmsRepacks.id });

        // Create movement records (numbers pre-generated above)
        await tx.insert(wmsStockMovements).values({
          movementNumber: movementNumberOut,
          movementType: 'repack_out',
          lwin18: sourceStock.lwin18,
          productName: sourceStock.productName,
          quantityCases: sourceQuantityCases,
          fromLocationId: sourceStock.locationId,
          lotNumber: sourceStock.lotNumber,
          scannedBarcodes: deactivatedBarcodes,
          notes: isCombine
            ? `Combined ${sourceQuantityCases}×${sourceCaseConfig}-pack into ${targetCaseConfig}-pack (${repackNumber})`
            : `Repacked to ${targetCaseConfig}-pack (${repackNumber})`,
          performedBy: ctx.user.id,
          performedAt: new Date(),
          fromOwnerId: sourceStock.ownerId,
          stockId: sourceStock.id,
          idempotencyKey: input.idempotencyKey ? `${input.idempotencyKey}:0` : null,
        });

        await tx.insert(wmsStockMovements).values({
          movementNumber: movementNumberIn,
          movementType: 'repack_in',
          lwin18: targetLwin18,
          productName: targetProductName,
          quantityCases: targetQuantityCases,
          toLocationId: targetLocationId,
          lotNumber: sourceStock.lotNumber,
          scannedBarcodes: newCaseLabels.map((l) => l.barcode),
          notes: isCombine
            ? `Combined into ${targetCaseConfig}-pack from ${sourceQuantityCases}×${sourceCaseConfig}-pack (${repackNumber})`
            : `Repacked from ${sourceCaseConfig}-pack (${repackNumber})`,
          performedBy: ctx.user.id,
          performedAt: new Date(),
        });

        const packSize = `${targetCaseConfig}x${bottleSize}`;

        return {
          success: true,
          repackNumber,
          repackId: repack.id,
          source: {
            lwin18: sourceStock.lwin18,
            productName: sourceStock.productName,
            caseConfig: sourceCaseConfig,
            quantityCases: sourceQuantityCases,
            locationId: sourceStock.locationId,
            deactivatedBarcodes,
          },
          target: {
            lwin18: targetLwin18,
            productName: targetProductName,
            caseConfig: targetCaseConfig,
            quantityCases: targetQuantityCases,
            stockId: targetStockId,
            locationId: targetLocationId,
            newCaseLabels,
            packSize,
            vintage: sourceStock.vintage,
            owner: sourceStock.ownerName,
            lotNumber: sourceStock.lotNumber,
          },
          target2: null as null | {
            lwin18: string;
            productName: string;
            caseConfig: number;
            quantityCases: number;
            stockId: string;
            locationId: string;
            newCaseLabels: Array<{ id: string; barcode: string }>;
            packSize: string;
            vintage: number | null;
            owner: string | null;
            lotNumber: string | null;
          },
        };
      });
    }

    // ─── UNEVEN (CUSTOM) SPLIT ───
    const { bottlesToRemove, destination2LocationId } = input;

    if (sourceQuantityCases !== 1) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Custom split only supports 1 source case at a time',
      });
    }

    if (bottlesToRemove >= sourceCaseConfig) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: `Cannot remove ${bottlesToRemove} bottles from a ${sourceCaseConfig}-pack`,
      });
    }

    const removedConfig = bottlesToRemove;
    const remainingConfig = sourceCaseConfig - bottlesToRemove;

    const removedLwin18 = buildLwin18WithConfig(sourceStock.lwin18, removedConfig);
    const remainingLwin18 = buildLwin18WithConfig(sourceStock.lwin18, remainingConfig);

    const removedProductName = `${baseName} (${removedConfig}x)`;
    const remainingProductName = `${baseName} (${remainingConfig}x)`;

    // Removed portion goes to destinationLocationId, remaining to destination2LocationId
    const removedLocationId = targetLocationId;
    const remainingLocationId = destination2LocationId ?? targetLocationId;

    // Pre-generate all numbers BEFORE transaction (avoids connection pool deadlock)
    // Use offsets so concurrent calls don't get the same sequence number
    const repackNumber = await generateRepackNumber();
    const movementNumberOut = await generateMovementNumber();
    const movementNumberIn1 = await generateMovementNumber();
    const movementNumberIn2 = await generateMovementNumber();

    /*
      The case being split has to be one nobody has already been promised.

      The main repack path checks this; this branch did not, so splitting a
      case out of a fully reserved row drove availableCases negative and left
      reservations pointing at cases that were no longer whole. That is how a
      row came to read 1 case, 2 reserved, -1 available.
    */
    if (sourceStock.availableCases < 1) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message:
          `No unreserved case to split — all ${sourceStock.quantityCases} ` +
          `case(s) here are reserved against orders. Release the reservation ` +
          `first, or split from another location.`,
      });
    }

    return await db.transaction(async (tx) => {
      await refuseRepeatedAction(tx, input.idempotencyKey);

      // Decrease source stock by 1

      await tx
        .update(wmsStock)
        .set({
          quantityCases: sql`${wmsStock.quantityCases} - 1`,
          availableCases: sql`${wmsStock.availableCases} - 1`,
          updatedAt: new Date(),
        })
        .where(and(eq(wmsStock.id, stockId), sql`${wmsStock.availableCases} >= 1`))
        .returning({ id: wmsStock.id })
        .then((rows) => {
          if (rows.length === 0) throw repackRaced();
          return rows;
        });

      // Create/update stock for removed portion (target 1)
      const removedStockId = await findOrCreateStock(
        tx,
        removedLwin18,
        removedProductName,
        removedConfig,
        1,
        removedLocationId,
        sourceStock,
      );

      // Create/update stock for remaining portion (target 2)
      const remainingStockId = await findOrCreateStock(
        tx,
        remainingLwin18,
        remainingProductName,
        remainingConfig,
        1,
        remainingLocationId,
        sourceStock,
      );

      // Deactivate 1 source case label
      const sourceLabels = await tx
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
        .limit(1);

      const deactivatedBarcodes: string[] = [];
      for (const label of sourceLabels) {
        await tx
          .update(wmsCaseLabels)
          .set({ isActive: false, updatedAt: new Date() })
          .where(eq(wmsCaseLabels.id, label.id));
        deactivatedBarcodes.push(label.barcode);
      }

      // Create case labels for both targets
      const removedLabels = await createCaseLabels(
        tx,
        removedLwin18,
        removedProductName,
        1,
        removedLocationId,
        sourceStock.lotNumber,
        sourceStock.shipmentId,
      );

      const remainingLabels = await createCaseLabels(
        tx,
        remainingLwin18,
        remainingProductName,
        1,
        remainingLocationId,
        sourceStock.lotNumber,
        sourceStock.shipmentId,
      );

      // Create repack record with both targets
      const [repack] = await tx
        .insert(wmsRepacks)
        .values({
          repackNumber,
          sourceLwin18: sourceStock.lwin18,
          sourceProductName: sourceStock.productName,
          sourceCaseConfig,
          sourceQuantityCases: 1,
          sourceStockId: stockId,
          targetLwin18: removedLwin18,
          targetProductName: removedProductName,
          targetCaseConfig: removedConfig,
          targetQuantityCases: 1,
          targetStockId: removedStockId,
          target2Lwin18: remainingLwin18,
          target2ProductName: remainingProductName,
          target2CaseConfig: remainingConfig,
          target2QuantityCases: 1,
          target2StockId: remainingStockId,
          locationId: sourceStock.locationId,
          ownerId: sourceStock.ownerId,
          performedBy: ctx.user.id,
          performedAt: new Date(),
          notes,
        })
        .returning({ id: wmsRepacks.id });

      // Create 3 movements (numbers pre-generated above)
      await tx.insert(wmsStockMovements).values({
        movementNumber: movementNumberOut,
        movementType: 'repack_out',
        lwin18: sourceStock.lwin18,
        productName: sourceStock.productName,
        quantityCases: 1,
        fromLocationId: sourceStock.locationId,
        lotNumber: sourceStock.lotNumber,
        scannedBarcodes: deactivatedBarcodes,
        notes: `Custom split to ${removedConfig}-pack + ${remainingConfig}-pack (${repackNumber})`,
        performedBy: ctx.user.id,
        performedAt: new Date(),
        fromOwnerId: sourceStock.ownerId,
        stockId: sourceStock.id,
        idempotencyKey: input.idempotencyKey ? `${input.idempotencyKey}:0` : null,
      });

      await tx.insert(wmsStockMovements).values({
        movementNumber: movementNumberIn1,
        movementType: 'repack_in',
        lwin18: removedLwin18,
        productName: removedProductName,
        quantityCases: 1,
        toLocationId: removedLocationId,
        lotNumber: sourceStock.lotNumber,
        scannedBarcodes: removedLabels.map((l) => l.barcode),
        notes: `Custom split from ${sourceCaseConfig}-pack — removed portion (${repackNumber})`,
        performedBy: ctx.user.id,
        performedAt: new Date(),
      });

      await tx.insert(wmsStockMovements).values({
        movementNumber: movementNumberIn2,
        movementType: 'repack_in',
        lwin18: remainingLwin18,
        productName: remainingProductName,
        quantityCases: 1,
        toLocationId: remainingLocationId,
        lotNumber: sourceStock.lotNumber,
        scannedBarcodes: remainingLabels.map((l) => l.barcode),
        notes: `Custom split from ${sourceCaseConfig}-pack — remaining portion (${repackNumber})`,
        performedBy: ctx.user.id,
        performedAt: new Date(),
      });

      const removedPackSize = `${removedConfig}x${bottleSize}`;
      const remainingPackSize = `${remainingConfig}x${bottleSize}`;

      return {
        success: true,
        repackNumber,
        repackId: repack.id,
        source: {
          lwin18: sourceStock.lwin18,
          productName: sourceStock.productName,
          caseConfig: sourceCaseConfig,
          quantityCases: 1,
          locationId: sourceStock.locationId,
          deactivatedBarcodes,
        },
        target: {
          lwin18: removedLwin18,
          productName: removedProductName,
          caseConfig: removedConfig,
          quantityCases: 1,
          stockId: removedStockId,
          locationId: removedLocationId,
          newCaseLabels: removedLabels,
          packSize: removedPackSize,
          vintage: sourceStock.vintage,
          owner: sourceStock.ownerName,
          lotNumber: sourceStock.lotNumber,
        },
        target2: {
          lwin18: remainingLwin18,
          productName: remainingProductName,
          caseConfig: remainingConfig,
          quantityCases: 1,
          stockId: remainingStockId,
          locationId: remainingLocationId,
          newCaseLabels: remainingLabels,
          packSize: remainingPackSize,
          vintage: sourceStock.vintage,
          owner: sourceStock.ownerName,
          lotNumber: sourceStock.lotNumber,
        },
      };
    });
  });

export default adminRepack;
