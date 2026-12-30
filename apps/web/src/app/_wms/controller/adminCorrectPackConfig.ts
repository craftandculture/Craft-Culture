import { TRPCError } from '@trpc/server';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';

import db from '@/database/client';
import { wmsCaseLabels, wmsStock, wmsStockMovements, wmsStockReservations } from '@/database/schema';
import { wmsOperatorProcedure } from '@/lib/trpc/procedures';

import generateCaseLabelBarcode from '../utils/generateCaseLabelBarcode';
import generateMovementNumber from '../utils/generateMovementNumber';

/**
 * Rebuild an LWIN18 with a different case config. LWIN-18 format:
 * LWIN11-VINTAGE-CASECONFIG-BOTTLESIZE
 */
const buildLwin18WithConfig = (sourceLwin18: string, newConfig: number) => {
  const parts = sourceLwin18.split('-');
  return `${parts.slice(0, -2).join('-')}-${newConfig.toString().padStart(2, '0')}-${parts[parts.length - 1]}`;
};

/**
 * Rebuild an LWIN18 with a different vintage (the second part). The LWIN7,
 * pack and bottle size stay as they are.
 */
const buildLwin18WithVintage = (sourceLwin18: string, vintage: number) => {
  const parts = sourceLwin18.split('-');
  if (parts.length < 4) return sourceLwin18;
  parts[1] = String(vintage).padStart(4, '0');
  return parts.join('-');
};

/** Swap any existing "(Nx)" / "(N Pack)" suffix for the corrected pack size. */
const withPackSuffix = (name: string, config: number) => {
  const base = name.replace(/ \(\d+x\)$/, '').replace(/ \(\d+ Pack\)$/, '');
  return base === name ? name : `${base} (${config}x)`;
};

/**
 * Correct a stock line's case config when the pack size was recorded wrongly.
 *
 * This is NOT a repack. A repack physically moves bottles between cases and so
 * conserves the bottle count (18×6 becomes 36×3). Here nothing is touched in
 * the warehouse — the same physical cases were only ever mis-described, so the
 * CASE count is preserved and the bottle count moves with the corrected pack
 * (18 cases recorded as 6-packs but actually 3-packs: 108 bottles → 54).
 *
 * Because the pack size is encoded in the LWIN18, correcting it re-keys the
 * stock onto the right SKU, merging into an existing line if one already sits
 * at that location for the same owner and lot. Case labels carry the LWIN18 in
 * their barcode, so the old ones are deactivated and reissued.
 *
 * @example
 *   await trpcClient.wms.admin.stock.correctPackConfig.mutate({
 *     stockId: 'uuid',
 *     newCaseConfig: 3,
 *     reason: 'Received as 6-pack, physically 3-pack',
 *   });
 */
const adminCorrectPackConfig = wmsOperatorProcedure
  .input(
    z.object({
      stockId: z.string().uuid(),
      newCaseConfig: z.number().int().positive('Pack size must be positive'),
      /**
       * The vintage, when it was recorded wrongly at receiving. Optional: the
       * pack alone can be corrected as before.
       */
      newVintage: z.number().int().min(1000).max(2100).optional(),
      /**
       * The wine's LWIN7, when the stock sits under another wine's code. Dom
       * Pérignon Chef de Cave Legacy Edition 2008 was received under plain Dom
       * Pérignon 2008 (1082656), so the two priced and picked as one wine;
       * Liv-ex lists the Legacy Edition as 1740608 (4 Dec 2026).
       */
      newLwin7: z
        .string()
        .regex(/^\d{7}$/, 'Wine code must be 7 digits')
        .optional(),
      /**
       * Cases to move onto the corrected code, when only some of the row is
       * the other wine. Two wines received under one code at the same bay
       * merge into one row: 9 Dom Pérignon 2008 and 4 of its Lenny Kravitz
       * Edition became 13 cases of "Dom Pérignon". Omitted: the whole row.
       */
      quantityCases: z.number().int().positive().optional(),
      /** The wine's name, when the corrected code is a different wine */
      newProductName: z.string().trim().min(1).max(200).optional(),
      reason: z.string().min(1, 'Reason is required'),
    }),
  )
  .mutation(async ({ input, ctx }) => {
    const {
      stockId,
      newCaseConfig,
      newVintage,
      newLwin7,
      quantityCases,
      newProductName: givenName,
      reason,
    } = input;

    const [stock] = await db
      .select()
      .from(wmsStock)
      .where(eq(wmsStock.id, stockId));

    if (!stock) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Stock record not found',
      });
    }

    // Falling back to zero made the audit note read "bottles 0 -> 72", which
    // reads as stock having appeared from nowhere. An unset pack is unknown,
    // not none.
    const oldCaseConfig = stock.caseConfig ?? null;
    const oldVintage = stock.vintage ?? null;
    const vintageChanges =
      newVintage !== undefined && newVintage !== oldVintage;
    const withPack = buildLwin18WithConfig(stock.lwin18, newCaseConfig);
    const withVintage =
      newVintage !== undefined
        ? buildLwin18WithVintage(withPack, newVintage)
        : withPack;
    const newLwin18 =
      newLwin7 !== undefined
        ? withVintage.replace(/^[^-]+/, newLwin7)
        : withVintage;
    const wineChanges =
      newLwin7 !== undefined && !stock.lwin18.startsWith(`${newLwin7}-`);

    /*
      Nothing to do only when the pack AND the code already agree.

      They can disagree on their own: HAMA Rum Signature sat as
      RUMHAM700B-0000-12-00700 with a 6-pack config, and 58 cases × 6 was the
      348 bottles the row itself reported — so the config was right and the
      code was wrong. Returning early on the config alone made that row
      unfixable from here, and the code is what every SKU-keyed lookup reads.
    */
    if (
      oldCaseConfig === newCaseConfig &&
      newLwin18 === stock.lwin18 &&
      !vintageChanges &&
      !wineChanges
    ) {
      return {
        success: true,
        noChange: true,
        stockId,
        caseConfig: newCaseConfig,
      };
    }
    const packName = withPackSuffix(stock.productName, newCaseConfig);
    // The vintage is usually written into the name too; keep the two in step
    const newProductName = givenName
      ? givenName
      : vintageChanges && oldVintage !== null
        ? packName.replace(
            new RegExp(`\\b${oldVintage}\\b`, 'g'),
            String(newVintage),
          )
        : packName;
    const splitting =
      quantityCases !== undefined && quantityCases < stock.quantityCases;
    if (quantityCases !== undefined && quantityCases > stock.quantityCases) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: `This bay holds ${stock.quantityCases} cases`,
      });
    }
    // Only free cases split off; a held case stays with the order holding it
    if (splitting && quantityCases > stock.availableCases) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: `Only ${stock.availableCases} of these cases are free to move; release the hold first`,
      });
    }
    if (splitting && !wineChanges && !vintageChanges) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Part of a row can only move to a different wine or vintage',
      });
    }
    const cases = quantityCases ?? stock.quantityCases;
    const oldBottles = oldCaseConfig === null ? null : cases * oldCaseConfig;
    const newBottles = cases * newCaseConfig;

    // Generated before the transaction: on Neon serverless, running the number
    // generator inside one can deadlock the connection pool (same as repack).
    const movementNumber = await generateMovementNumber();

    const result = await db.transaction(async (tx) => {
      /*
        Locked, and checked again: the row was read before the transaction,
        and the writes below used to set absolute figures from that read, so a
        pick made in between came back onto the shelf.
      */
      const [locked] = await tx
        .select({ quantityCases: wmsStock.quantityCases, availableCases: wmsStock.availableCases })
        .from(wmsStock)
        .where(eq(wmsStock.id, stockId))
        .for('update');
      if (
        !locked ||
        locked.quantityCases !== stock.quantityCases ||
        (splitting && cases > locked.availableCases)
      ) {
        throw new TRPCError({
          code: 'CONFLICT',
          message: 'This stock changed while the correction was being made. Refresh and try again.',
        });
      }

      // Merge into this shipment's row for the corrected SKU at this location
      // (one row per wine, bay, shipment and owner), never another shipment's.
      const [existing] = await tx
        .select()
        .from(wmsStock)
        .where(
          and(
            eq(wmsStock.locationId, stock.locationId),
            eq(wmsStock.lwin18, newLwin18),
            eq(wmsStock.ownerId, stock.ownerId),
            stock.shipmentId === null
              ? isNull(wmsStock.shipmentId)
              : eq(wmsStock.shipmentId, stock.shipmentId),
          ),
        )
        .for('update');

      /*
        Never merge a held row into a for-sale one, or the reverse: the kept
        row's flags win, so a member's held bottles would go on sale (or
        offered wine would vanish from sale). Two parcels kept apart instead.
      */
      if (
        existing &&
        existing.id !== stockId &&
        (!!existing.notForSale !== !!stock.notForSale || !!existing.pickOnly !== !!stock.pickOnly)
      ) {
        throw new TRPCError({
          code: 'CONFLICT',
          message:
            `${stock.ownerName ?? 'The owner'} already has ${newProductName} at this bay, held differently ` +
            '(one for sale, one held or reserved for an order). Correct it from Stock Explorer or ask the office.',
        });
      }

      let targetStockId = stockId;

      if (splitting) {
        await tx
          .update(wmsStock)
          .set({
            quantityCases: sql`${wmsStock.quantityCases} - ${cases}`,
            availableCases: sql`${wmsStock.availableCases} - ${cases}`,
            updatedAt: new Date(),
          })
          .where(eq(wmsStock.id, stockId));

        if (existing && existing.id !== stockId) {
          await tx
            .update(wmsStock)
            .set({
              quantityCases: sql`${wmsStock.quantityCases} + ${cases}`,
              availableCases: sql`${wmsStock.availableCases} + ${cases}`,
              // The same wine: a line with no customs record takes this one's
              reExportBoeNumber: existing.reExportBoeNumber ?? stock.reExportBoeNumber,
              updatedAt: new Date(),
            })
            .where(eq(wmsStock.id, existing.id));
          targetStockId = existing.id;
        } else {
          const {
            id: _id,
            createdAt: _createdAt,
            updatedAt: _updatedAt,
            ...rest
          } = stock;
          const [created] = await tx
            .insert(wmsStock)
            .values({
              ...rest,
              lwin18: newLwin18,
              productName: newProductName,
              caseConfig: newCaseConfig,
              ...(newVintage !== undefined ? { vintage: newVintage } : {}),
              quantityCases: cases,
              availableCases: cases,
              reservedCases: 0,
              openBottles: 0,
            })
            .returning({ id: wmsStock.id });
          targetStockId = created?.id ?? stockId;
        }
      } else if (existing && existing.id !== stockId) {
        await tx
          .update(wmsStock)
          .set({
            quantityCases: sql`${wmsStock.quantityCases} + ${stock.quantityCases}`,
            availableCases: sql`${wmsStock.availableCases} + ${stock.availableCases}`,
            reservedCases: sql`COALESCE(${wmsStock.reservedCases}, 0) + ${stock.reservedCases ?? 0}`,
            // A cracked case's open bottles go with the cases
            openBottles: sql`COALESCE(${wmsStock.openBottles}, 0) + ${stock.openBottles ?? 0}`,
            reExportBoeNumber: existing.reExportBoeNumber ?? stock.reExportBoeNumber,
            updatedAt: new Date(),
          })
          .where(eq(wmsStock.id, existing.id));
        // Reservations on the row being merged away follow its cases
        await tx
          .update(wmsStockReservations)
          .set({ stockId: existing.id })
          .where(eq(wmsStockReservations.stockId, stockId));
        /*
          Emptied, not deleted. Pick lines, repacks, counts, cellar releases,
          sale offers, movements and payouts all point at stock rows; deleting
          this one failed on their foreign keys or left them pointing at
          nothing. An empty row harms nothing.
        */
        await tx
          .update(wmsStock)
          .set({ quantityCases: 0, availableCases: 0, reservedCases: 0, openBottles: 0, updatedAt: new Date() })
          .where(eq(wmsStock.id, stockId));
        targetStockId = existing.id;
      } else {
        await tx
          .update(wmsStock)
          .set({
            lwin18: newLwin18,
            productName: newProductName,
            caseConfig: newCaseConfig,
            ...(newVintage !== undefined ? { vintage: newVintage } : {}),
            updatedAt: new Date(),
          })
          .where(eq(wmsStock.id, stockId));
      }

      // Case-label barcodes embed the LWIN18, so the old ones no longer
      // describe what is on the shelf. Retire them and reissue.
      const oldLabels = await tx
        .select()
        .from(wmsCaseLabels)
        .where(
          and(
            eq(wmsCaseLabels.currentLocationId, stock.locationId),
            eq(wmsCaseLabels.lwin18, stock.lwin18),
            stock.lotNumber === null
              ? isNull(wmsCaseLabels.lotNumber)
              : eq(wmsCaseLabels.lotNumber, stock.lotNumber),
            eq(wmsCaseLabels.isActive, true),
          ),
        )
        .limit(cases);

      for (const label of oldLabels) {
        await tx
          .update(wmsCaseLabels)
          .set({ isActive: false, updatedAt: new Date() })
          .where(eq(wmsCaseLabels.id, label.id));
      }

      const existingForTarget = await tx
        .select({ id: wmsCaseLabels.id })
        .from(wmsCaseLabels)
        .where(eq(wmsCaseLabels.lwin18, newLwin18));
      let sequence = existingForTarget.length + 1;

      const newBarcodes: string[] = [];
      for (let i = 0; i < oldLabels.length; i++) {
        const barcode = generateCaseLabelBarcode(newLwin18, sequence);
        sequence++;
        await tx.insert(wmsCaseLabels).values({
          barcode,
          lwin18: newLwin18,
          productName: newProductName,
          currentLocationId: stock.locationId,
          lotNumber: stock.lotNumber,
          shipmentId: stock.shipmentId,
          isActive: true,
        });
        newBarcodes.push(barcode);
      }

      await tx.insert(wmsStockMovements).values({
        movementNumber,
        movementType: 'adjust',
        lwin18: newLwin18,
        productName: newProductName,
        quantityCases: 0, // cases unchanged — only the pack size was wrong
        fromLocationId: stock.locationId,
        toLocationId: stock.locationId,
        notes: wineChanges
          ? `WINE CODE CORRECTION: ${reason} (${stock.lwin18} → ${newLwin18}; ${cases} of ${stock.quantityCases} cases${splitting ? ' moved to their own line' : ', unchanged'})`
          : vintageChanges
          ? `VINTAGE CORRECTION: ${reason} (${stock.lwin18} → ${newLwin18}; vintage ${oldVintage ?? 'unset'} → ${newVintage}; ${cases} cases, pack ${oldCaseConfig ?? 'unset'} → ${newCaseConfig})`
          : oldCaseConfig === newCaseConfig
            ? // The pack was already right; only the code disagreed with it.
              `CODE CORRECTION: ${reason} (${stock.lwin18} → ${newLwin18}; ${cases} cases of ${newCaseConfig}, ${newBottles} bottles, unchanged)`
            : `PACK CORRECTION: ${reason} (${stock.lwin18} ${oldCaseConfig ?? 'unset'}-pack → ${newLwin18} ${newCaseConfig}-pack; ${cases} cases unchanged, bottles ${oldBottles ?? 'unknown'} → ${newBottles})`,
        reasonCode: 'pack_correction',
        performedBy: ctx.user.id,
        performedAt: new Date(),
      });

      return { targetStockId, relabelled: newBarcodes.length };
    });

    return {
      success: true,
      stockId: result.targetStockId,
      mergedInto:
        result.targetStockId !== stockId ? result.targetStockId : null,
      lwin18: newLwin18,
      productName: newProductName,
      caseConfig: newCaseConfig,
      vintage: newVintage ?? oldVintage,
      vintageChanged: vintageChanges,
      wineChanged: wineChanges,
      cases,
      bottlesBefore: oldBottles,
      bottlesAfter: newBottles,
      relabelled: result.relabelled,
    };
  });

export default adminCorrectPackConfig;
