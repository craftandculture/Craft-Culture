import { TRPCError } from '@trpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';

import normalizeLwin18 from '@/app/_lwin/utils/normalizeLwin18';
import db from '@/database/client';
import {
  logisticsShipmentItems,
  logisticsShipments,
  lwinWines,
} from '@/database/schema';
import { adminProcedure } from '@/lib/trpc/procedures';

import packFromLwin from '../utils/packFromLwin';
import recalcShipmentTotals from '../utils/recalcShipmentTotals';
import syncReceivedAvailability from '../utils/syncReceivedAvailability';

const updateItemSchema = z.object({
  itemId: z.string().uuid(),
  productName: z.string().min(1).optional(),
  lwin: z.string().nullable().optional(),
  supplierSku: z.string().nullable().optional(),
  hsCode: z.string().nullable().optional(),
  countryOfOrigin: z.string().nullable().optional(),
  producer: z.string().nullable().optional(),
  vintage: z.number().nullable().optional(),
  region: z.string().nullable().optional(),
  /**
   * Zero is meaningful: a line billed as loose bottles has no case of its own.
   *
   * A minimum of one made the shape unsettable, so every correction to such a
   * line was rejected by the schema before it reached the table.
   */
  cases: z.number().int().min(0).optional(),
  bottlesPerCase: z.number().int().min(1).nullable().optional(),
  bottleSizeMl: z.number().int().min(1).nullable().optional(),
  productCostPerBottle: z.number().nullable().optional(),
  /**
   * The supplier's price per bottle, in the currency the line is billed in.
   *
   * The source amounts were only ever written by an import, so a line priced
   * wrongly on the document could not be corrected without clearing the
   * shipment and re-importing it, losing every mapping made since. Jon de
   * Jager's SHP-2026-0040 needed BGV's own per-case values in pounds (Kevin,
   * 7 December 2026). The line total follows from the bottles, and the USD
   * figures follow at the shipment's recorded rate.
   */
  sourceUnitPrice: z.number().min(0).optional(),
  overrideOwnerId: z.string().uuid().nullable().optional(),
  overrideOwnerName: z.string().nullable().optional(),
  /** Null inherits the shipment's setting rather than forcing a choice */
  notForSale: z.boolean().nullable().optional(),
  /** Reserved for orders: never listed, but an order may pick it */
  pickOnly: z.boolean().optional(),
});

/**
 * Update a shipment item's product identification fields
 *
 * Used by Head of Logistics to map LWIN codes and supplier SKUs
 * before goods arrive at warehouse.
 */
const adminUpdateItem = adminProcedure.input(updateItemSchema).mutation(async ({ input }) => {
  const { itemId, ...updateFields } = input;

  // Verify item exists
  const [existingItem] = await db
    .select()
    .from(logisticsShipmentItems)
    .where(eq(logisticsShipmentItems.id, itemId));

  if (!existingItem) {
    throw new TRPCError({
      code: 'NOT_FOUND',
      message: 'Shipment item not found',
    });
  }

  // Build update object — only include provided fields
  const updateData: Partial<typeof logisticsShipmentItems.$inferInsert> = {
    updatedAt: new Date(),
  };

  const fieldMap = [
    'productName', 'lwin', 'supplierSku', 'hsCode', 'countryOfOrigin',
    'producer', 'vintage', 'region', 'bottlesPerCase', 'bottleSizeMl', 'cases', 'productCostPerBottle',
    'overrideOwnerId', 'overrideOwnerName', 'notForSale', 'pickOnly',
  ] as const;

  for (const key of fieldMap) {
    if (updateFields[key] !== undefined) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (updateData as any)[key] = updateFields[key];
    }
  }

  // Normalize LWIN to the canonical dashed form (raw 18-digit supplier codes
  // like Cult Wines' would otherwise create duplicate stock lines)
  if (updateData.lwin != null) {
    updateData.lwin = normalizeLwin18(updateData.lwin);
  }

  /**
   * Latching a LWIN settles the pack, because the LWIN already states it.
   *
   * `1148811-0000-02-00750` is a two-bottle pack of 75cl. Reading that off by
   * eye and typing it back in was the manual pass over this shipment — 163
   * lines of transcribing a number the code already carried.
   *
   * The bottle count is held and the cases recomputed, not the other way
   * round: the supplier billed bottles, so bottles are the fact. Anything the
   * caller set explicitly wins, since a correction should not be undone by
   * the code it is correcting.
   */
  const derived =
    updateFields.lwin !== undefined ? packFromLwin(updateData.lwin) : null;

  if (derived) {
    if (updateFields.bottlesPerCase === undefined) {
      updateData.bottlesPerCase = derived.bottlesPerCase;
    }

    if (updateFields.bottleSizeMl === undefined) {
      updateData.bottleSizeMl = derived.bottleSizeMl;
    }

    const bottles = existingItem.totalBottles ?? 0;
    const pack = updateData.bottlesPerCase ?? derived.bottlesPerCase;

    if (bottles > 0 && pack > 0 && updateFields.cases === undefined) {
      /*
        A line carrying no case keeps none.

        Three bottles out of a twelve-pack travel in a mixed carton shared with
        other lines, and only the packer knows how many cartons that makes — so
        the line records zero and the cartons are declared on the shipment.
        Rounding up to one here re-invented exactly the boxes that were removed
        this morning, and did it invisibly: mapping two wines to their LWINs
        walked a reconciled shipment from 11 cases to 13.

        Where the line does have cases, a pack that fails to divide the billed
        bottles is a real finding — a wrong LWIN format or a misread invoice —
        so it rounds up and leaves the bottles alone for someone to see.
      */
      updateData.cases =
        existingItem.cases === 0 ? 0 : Math.max(1, Math.ceil(bottles / pack));
    }

    /*
      A LWIN carries the wine's identity, so choosing one takes it.

      Choosing a different LWIN is a person saying "this line is that wine",
      so the name, producer, region and country follow the record (Kevin, 19
      October 2026). Before, only blanks were filled: a line read off an
      invoice as "Meursault · Domaine Antoine Jobard" and mapped to a
      different Meursault kept the supplier's name and producer beside the
      new code, and the line said one wine while the LWIN said another.

      Anything sent in the same request wins, so the sheet, which shows the
      name for review, still has the last word. Re-saving the same LWIN
      changes nothing, so a typed correction is never undone by its own code.
    */
    const wineLwin = updateData.lwin?.slice(0, 7);
    const isNewLwin =
      Boolean(updateData.lwin) &&
      normalizeLwin18(existingItem.lwin ?? '') !== updateData.lwin;

    if (wineLwin && /^\d{7}$/.test(wineLwin)) {
      const [record] = await db
        .select({
          displayName: lwinWines.displayName,
          producerTitle: lwinWines.producerTitle,
          producerName: lwinWines.producerName,
          region: lwinWines.region,
          subRegion: lwinWines.subRegion,
          country: lwinWines.country,
        })
        .from(lwinWines)
        .where(eq(lwinWines.lwin, wineLwin))
        .limit(1);

      if (record) {
        const producer = [record.producerTitle, record.producerName]
          .filter(Boolean)
          .join(' ');
        const region = record.subRegion ?? record.region;

        /* A new LWIN replaces; the same LWIN only fills what is blank */
        const take = (current: string | null | undefined, sent: unknown) =>
          sent === undefined && (isNewLwin || !current);

        if (record.displayName && take(existingItem.productName, updateFields.productName)) {
          updateData.productName = record.displayName;
        }

        if (producer && take(existingItem.producer, updateFields.producer)) {
          updateData.producer = producer;
        }

        if (region && take(existingItem.region, updateFields.region)) {
          updateData.region = region;
        }

        if (record.country && take(existingItem.countryOfOrigin, updateFields.countryOfOrigin)) {
          updateData.countryOfOrigin = record.country;
        }
      }
    }

    // The vintage is in the code's second field, and a line without one is
    // unsellable — it cannot be matched to stock or priced.
    const codedVintage = Number(updateData.lwin?.split('-')[1] ?? 0);

    if (
      codedVintage > 1000 &&
      !existingItem.vintage &&
      updateFields.vintage === undefined
    ) {
      updateData.vintage = codedVintage;
    }
  }

  // Recalculate totalBottles if cases or bottlesPerCase changed
  const newCases = updateFields.cases ?? existingItem.cases;
  const newBpc = updateFields.bottlesPerCase ?? existingItem.bottlesPerCase ?? 12;
  if (
    !derived &&
    (updateFields.cases !== undefined || updateFields.bottlesPerCase !== undefined) &&
    // Cases times pack is zero for a line billed as loose bottles, and the
    // bottles on it were the one thing the invoice was certain about.
    newCases > 0
  ) {
    updateData.totalBottles = newCases * newBpc;
  }

  /*
    A corrected supplier price carries its total and its USD figures with it,
    so the line never shows a new source amount beside the old cost.
  */
  /*
    Converted at the shipment's rate only when the line is billed in the
    shipment's currency (as priceShipmentInUsd converts), at 1 when it is in
    dollars, and otherwise not at all. It took the shipment's rate whatever
    the line's own currency, so a pound price corrected on a euro shipment
    was costed at the euro rate, about 15% low.
  */
  let fxNote: string | null = null;

  if (updateFields.sourceUnitPrice !== undefined) {
    const bottles = updateData.totalBottles ?? existingItem.totalBottles ?? 0;
    const [shipment] = await db
      .select({
        fxRateToUsd: logisticsShipments.fxRateToUsd,
        sourceCurrency: logisticsShipments.sourceCurrency,
      })
      .from(logisticsShipments)
      .where(eq(logisticsShipments.id, existingItem.shipmentId))
      .limit(1);
    const shipmentCurrency = shipment?.sourceCurrency?.toUpperCase() ?? null;
    // As priceShipmentInUsd reads it: the line's, else the shipment's, else dollars
    const lineCurrency =
      existingItem.sourceCurrency?.toUpperCase() ?? shipmentCurrency ?? 'USD';
    const rate =
      lineCurrency === 'USD'
        ? 1
        : lineCurrency === shipmentCurrency && shipment?.fxRateToUsd != null
          ? shipment.fxRateToUsd
          : null;
    const total = Math.round(updateFields.sourceUnitPrice * bottles * 100) / 100;

    updateData.sourceUnitPrice = updateFields.sourceUnitPrice;
    updateData.sourceTotal = total;

    if (rate !== null) {
      if (updateFields.productCostPerBottle === undefined) {
        updateData.productCostPerBottle =
          Math.round(updateFields.sourceUnitPrice * rate * 10_000) / 10_000;
      }

      updateData.declaredValueUsd = Math.round(total * rate * 100) / 100;
    } else {
      /*
        No rate for this line's currency: the old USD figures would sit beside
        a new supplier price they no longer describe, so they are cleared
        rather than left wrong (a USD cost typed in the same edit is kept).
      */
      if (updateFields.productCostPerBottle === undefined) {
        updateData.productCostPerBottle = null;
      }

      updateData.declaredValueUsd = null;
      fxNote =
        lineCurrency === shipmentCurrency
          ? `No ${lineCurrency} rate is set on the shipment, so the USD cost was cleared. Price the shipment in USD to convert it.`
          : `The line is in ${lineCurrency} but the shipment's rate is for ${shipmentCurrency ?? 'another currency'}, so the USD cost was cleared. Enter the USD cost on the line.`;
    }
  }

  // Update the item
  const [updatedItem] = await db
    .update(logisticsShipmentItems)
    .set(updateData)
    .where(eq(logisticsShipmentItems.id, itemId))
    .returning();

  // Recompute shipment totals from line items when cases/pack changed
  if (updateFields.cases !== undefined || updateFields.bottlesPerCase !== undefined) {
    await recalcShipmentTotals(existingItem.shipmentId);
  }

  // A line's answer reaches stock already received under it, not only the next
  if (updateFields.notForSale !== undefined || updateFields.pickOnly !== undefined) {
    await syncReceivedAvailability([existingItem.shipmentId]);
  }

  /** Why the USD cost was not worked out from the new supplier price, if it was not */
  return updatedItem ? { ...updatedItem, fxNote } : updatedItem;
});

export default adminUpdateItem;
