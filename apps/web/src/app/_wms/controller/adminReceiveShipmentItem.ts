import { TRPCError } from '@trpc/server';
import { and, eq, inArray, like, sql } from 'drizzle-orm';
import { after } from 'next/server';

import landShipmentItems from '@/app/_buying/data/landShipmentItems';
import notifyPartnerOfShipment from '@/app/_logistics/data/notifyPartnerOfShipment';
import advanceShipmentIntakes from '@/app/_onboarding/data/advanceShipmentIntakes';
import announceShipment from '@/app/_wms/data/announceShipment';
import db from '@/database/client';
import {
  logisticsShipmentItems,
  logisticsShipments,
  partners,
  wmsLocations,
  wmsStock,
  wmsStockMovements,
} from '@/database/schema';
import { wmsOperatorProcedure } from '@/lib/trpc/procedures';
import { findOrCreateWineItem } from '@/lib/zoho/items';
import logger from '@/utils/logger';

import receiveSingleItemSchema from '../schemas/receiveSingleItemSchema';
import claimCaseLabels from '../utils/claimCaseLabels';
import generateMovementNumber from '../utils/generateMovementNumber';
import getCategoryFromHsCode from '../utils/getCategoryFromHsCode';
import notifyOwnerOfArrival from '../utils/notifyOwnerOfArrival';
import receivingLwin18 from '../utils/receivingLwin18';
import resyncWaitingPickLists from '../utils/resyncWaitingPickLists';

/**
 * Receive a single item from a shipment into the WMS (incremental receiving)
 *
 * Commits one product at a time as it's processed, creating stock records,
 * case labels, and movement logs immediately. The shipment transitions to
 * 'partially_received' on the first item and stays there until finalized.
 *
 * @example
 *   await trpcClient.wms.admin.receiving.receiveShipmentItem.mutate({
 *     shipmentId: 'uuid',
 *     lotNumber: '2026-02-14-001',
 *     item: {
 *       shipmentItemId: 'uuid',
 *       receivedCases: 15,
 *       locationAssignments: [
 *         { locationId: 'uuid', cases: 5 },
 *         { locationId: 'uuid', cases: 10 },
 *       ],
 *     },
 *   });
 */
const adminReceiveShipmentItem = wmsOperatorProcedure
  .input(receiveSingleItemSchema)
  .mutation(async ({ input, ctx }) => {
    const { shipmentId, lotNumber, notes } = input;
    const receivedItem = input.item;

    // 1. Validate the shipment exists and get partner info
    const [shipmentResult] = await db
      .select({
        shipment: logisticsShipments,
        partner: partners,
      })
      .from(logisticsShipments)
      .leftJoin(partners, eq(logisticsShipments.partnerId, partners.id))
      .where(eq(logisticsShipments.id, shipmentId));

    if (!shipmentResult) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Shipment not found',
      });
    }

    const { shipment, partner } = shipmentResult;

    // Block receiving for export shipments — stock was already dispatched
    if (shipment.type !== 'inbound') {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Only import (inbound) shipments can be received into WMS.',
      });
    }

    if (!partner) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message:
          'Shipment must have a partner associated for stock ownership. Please edit the shipment and assign a partner before receiving.',
      });
    }

    // 2. Validate all locations exist and build a code lookup map
    const locationIds = receivedItem.locationAssignments.map((a) => a.locationId);
    const uniqueLocationIds = [...new Set(locationIds)];

    const locations = await db
      .select({ id: wmsLocations.id, locationCode: wmsLocations.locationCode })
      .from(wmsLocations)
      .where(
        uniqueLocationIds.length === 1
          ? eq(wmsLocations.id, uniqueLocationIds[0]!)
          : inArray(wmsLocations.id, uniqueLocationIds),
      );

    if (locations.length !== uniqueLocationIds.length) {
      const foundIds = new Set(locations.map((l) => l.id));
      const missing = uniqueLocationIds.find((id) => !foundIds.has(id));
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: `Location ${missing} not found`,
      });
    }

    // 3. Get the shipment item
    const [shipmentItem] = await db
      .select()
      .from(logisticsShipmentItems)
      .where(eq(logisticsShipmentItems.id, receivedItem.shipmentItemId));

    if (!shipmentItem) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: `Shipment item ${receivedItem.shipmentItemId} not found`,
      });
    }

    // 4. Resolve product details
    /*
      A wine added on the dock is not the logistics line it is filed under —
      the screen sends the first line's id only because one is required. Its
      blanks stay blank rather than being filled from that other wine.
    */
    const line = receivedItem.isAddedItem ? null : shipmentItem;
    const actualBottlesPerCase = receivedItem.receivedBottlesPerCase ?? line?.bottlesPerCase ?? 12;
    const actualBottleSizeMl = receivedItem.receivedBottleSizeMl ?? line?.bottleSizeMl ?? 750;
    const productName = receivedItem.productName ?? shipmentItem.productName;
    const producer = receivedItem.producer ?? line?.producer ?? null;
    const vintage = receivedItem.vintage ?? line?.vintage ?? null;
    const supplierSku = receivedItem.supplierSku ?? line?.supplierSku ?? null;
    const hsCode = receivedItem.hsCode ?? line?.hsCode ?? null;
    const countryOfOrigin = receivedItem.countryOfOrigin ?? line?.countryOfOrigin ?? null;

    // Determine LWIN-18 — normalize to the canonical dashed form so a raw
    // 18-digit supplier LWIN (e.g. Cult Wines) matches the existing dashed
    // stock record instead of creating a duplicate.
    // The same code the label screen printed (receivingLwin18)
    const lwin18 = receivingLwin18({
      lwin: receivedItem.lwin,
      productName,
      producer,
      vintage,
      bottlesPerCase: actualBottlesPerCase,
      bottleSizeMl: actualBottleSizeMl,
    });

    // Build notes for the stock record
    let stockNotes = receivedItem.notes ?? '';
    if (receivedItem.isAddedItem) {
      stockNotes = `Added pack variant: ${actualBottlesPerCase}x${actualBottleSizeMl}ml. ${stockNotes}`;
    } else if (receivedItem.packChanged) {
      stockNotes = `Pack changed: expected ${shipmentItem.bottlesPerCase ?? 12}x${shipmentItem.bottleSizeMl ?? 750}ml, received ${actualBottlesPerCase}x${actualBottleSizeMl}ml. ${stockNotes}`;
    }

    // 5. Precompute split info for movement notes
    const totalReceivedCases = receivedItem.locationAssignments.reduce((sum, a) => sum + a.cases, 0);

    /*
      What is booked is what the bays hold, and that must be the count the
      operator confirmed. A count edited after the bays were labelled showed
      "All 8 cases assigned" while 10 were booked from the bays.
    */
    if (totalReceivedCases !== receivedItem.receivedCases) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: `The bays hold ${totalReceivedCases} case(s) but the count is ${receivedItem.receivedCases}. Fix the bays or the count, then confirm.`,
      });
    }
    const isSplit = receivedItem.locationAssignments.length > 1;

    // 6. Process each location assignment (same product, split across locations)
    /* Captured for the arrival notice, which is sent once the item is booked in. */
    /*
      A wine added on the dock belongs to the shipment's partner. It used to take
      the first line's override owner, because that line's id is the one the
      screen files it under, so a surplus case could be booked to a member.
    */
    const receivedOwnerId = line?.overrideOwnerId ?? partner.id;
    const receivedOwnerName = line?.overrideOwnerName ?? partner.businessName;
    const [owner] =
      receivedOwnerId === partner.id
        ? [{ type: partner.type }]
        : await db.select({ type: partners.type }).from(partners).where(eq(partners.id, receivedOwnerId));
    /*
      A private collector's wine is always held for them, whatever the line or
      shipment says. A member's wine arriving on sale would put it on the price
      lists; it goes on sale only through their own sale offer.
    */
    const isCollector = owner?.type === 'private_collector';
    const notForSale = isCollector || ((line?.notForSale ?? null) ?? shipment.notForSale);
    // Reserved for orders only means anything on held wine
    const pickOnly = notForSale && !!line?.pickOnly;
    const idempotencyKey = input.idempotencyKey ?? null;

    /*
      One transaction for the whole line. A retry of the same line (same key)
      finds its own movements and returns what was booked the first time.
      Before, any receipt to a bay already holding this shipment's wine was
      taken for a retry, so a second line of the same wine was silently
      dropped, while a genuine retry into a bay holding older stock was
      booked in twice.
    */
    const { createdStock, isRetry } = await db.transaction(async (tx) => {
      const created: Array<{
        stockId: string;
        locationId: string;
        cases: number;
        caseLabels: Array<{ id: string; barcode: string }>;
      }> = [];

      if (idempotencyKey) {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${idempotencyKey}))`);

        const earlier = await tx
          .select({
            idempotencyKey: wmsStockMovements.idempotencyKey,
            toLocationId: wmsStockMovements.toLocationId,
            quantityCases: wmsStockMovements.quantityCases,
            scannedBarcodes: wmsStockMovements.scannedBarcodes,
            stockId: wmsStockMovements.stockId,
          })
          .from(wmsStockMovements)
          .where(like(wmsStockMovements.idempotencyKey, `${idempotencyKey}:%`));

        if (earlier.length > 0) {
          for (const movement of earlier) {
            created.push({
              stockId: movement.stockId ?? '',
              locationId: movement.toLocationId ?? '',
              cases: movement.quantityCases,
              caseLabels: ((movement.scannedBarcodes as string[] | null) ?? []).map(
                (barcode) => ({ id: barcode, barcode }),
              ),
            });
          }
          return { createdStock: created, isRetry: true };
        }
      }

      for (const [index, assignment] of receivedItem.locationAssignments.entries()) {
        const itemLocationId = assignment.locationId;
        const assignmentCases = assignment.cases;

        /*
          This shipment's own row for the wine, bay and owner, never another
          shipment's: a receipt merged into an older row took on that row's
          shipment, BOE and lot, so a re-export quoted the wrong BOE. One row
          per wine, bay, shipment and owner is also what the unique index holds.
        */
        const [existingStock] = await tx
          .select()
          .from(wmsStock)
          .where(
            and(
              eq(wmsStock.lwin18, lwin18),
              eq(wmsStock.locationId, itemLocationId),
              eq(wmsStock.ownerId, receivedOwnerId),
              eq(wmsStock.shipmentId, shipmentId),
            ),
          )
          .limit(1)
          .for('update');

        if (existingStock && (existingStock.notForSale !== notForSale || existingStock.pickOnly !== pickOnly)) {
          throw new TRPCError({
            code: 'CONFLICT',
            message: `This bay already holds ${productName} from this shipment, ${existingStock.notForSale ? 'held for its owner' : 'on sale'}. Put these cases in a different bay.`,
          });
        }

        let stock: typeof wmsStock.$inferSelect | undefined;

        if (existingStock) {
          const [updatedStock] = await tx
            .update(wmsStock)
            .set({
              quantityCases: sql`${wmsStock.quantityCases} + ${assignmentCases}`,
              availableCases: sql`${wmsStock.availableCases} + ${assignmentCases}`,
              // This row may already hold stock from another shipment, so its BOE
              // is only unambiguous while it has none — never overwrite one
              reExportBoeNumber:
                existingStock.reExportBoeNumber ?? shipment.reExportBoeNumber,
              updatedAt: new Date(),
            })
            .where(eq(wmsStock.id, existingStock.id))
            .returning();
          stock = updatedStock;
        } else {
          const [newStock] = await tx
            .insert(wmsStock)
            .values({
              locationId: itemLocationId,
              ownerId: receivedOwnerId,
              ownerName: receivedOwnerName,
              lwin18,
              supplierSku,
              productName,
              producer,
              vintage,
              bottleSize: `${actualBottleSizeMl / 10}cl`,
              caseConfig: actualBottlesPerCase,
              quantityCases: assignmentCases,
              reservedCases: 0,
              availableCases: assignmentCases,
              lotNumber,
              receivedAt: new Date(),
              shipmentId,
              reExportBoeNumber: shipment.reExportBoeNumber,
              salesArrangement: 'consignment',
              /*
                The line decides, falling back to the shipment. Receiving is the
                last point where the distinction is still recorded anywhere — a
                stock row that arrives without it is indistinguishable from
                goods we bought to sell.
              */
              notForSale,
              pickOnly,
              expiryDate: receivedItem.expiryDate,
              isPerishable: !!receivedItem.expiryDate,
              category: getCategoryFromHsCode(hsCode),
              notes: stockNotes || undefined,
              photos: receivedItem.photos ?? [],
            })
            .returning();
          stock = newStock;
        }

        if (!stock) {
          throw new TRPCError({
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Could not book the stock in. Nothing was saved — try again.',
          });
        }

        const caseLabels = await claimCaseLabels(tx, {
          lwin18,
          productName,
          lotNumber,
          shipmentId,
          locationId: itemLocationId,
          count: assignmentCases,
        });

        const movementNumber = await generateMovementNumber(tx);
        const palletTag = assignment.isPalletized ? ' (pallet)' : '';
        const baseNote = notes
          ? `${notes}${palletTag}`
          : `Received from shipment ${shipment.shipmentNumber}${palletTag}`;
        const splitSuffix = isSplit
          ? ` [${assignmentCases} of ${totalReceivedCases} cases]`
          : '';

        await tx.insert(wmsStockMovements).values({
          movementNumber,
          movementType: 'receive',
          lwin18,
          supplierSku,
          productName,
          quantityCases: assignmentCases,
          toLocationId: itemLocationId,
          /* Whose wine arrived, so a member's statement can list it */
          toOwnerId: receivedOwnerId,
          stockId: stock.id,
          lotNumber,
          shipmentId,
          scannedBarcodes: caseLabels.map((l) => l.barcode),
          notes: `${baseNote}${splitSuffix}`,
          idempotencyKey: idempotencyKey ? `${idempotencyKey}:${index}` : null,
          performedBy: ctx.user.id,
          performedAt: new Date(),
        });

        created.push({
          stockId: stock.id,
          locationId: itemLocationId,
          cases: assignmentCases,
          caseLabels,
        });
      }

      // 7. Update shipment status to 'partially_received' if not already
      if (
        shipment.status !== 'partially_received' &&
        shipment.status !== 'delivered'
      ) {
        await tx
          .update(logisticsShipments)
          .set({
            status: 'partially_received',
            updatedAt: new Date(),
          })
          .where(eq(logisticsShipments.id, shipmentId));
      }

      return { createdStock: created, isRetry: false };
    });

    const casesReceived = createdStock.reduce((sum, s) => sum + s.cases, 0);

    // A retry booked nothing new: no Zoho call, no second arrival notice
    if (isRetry) {
      return {
        success: true,
        lwin18,
        productName,
        totalCases: casesReceived,
        stock: createdStock,
        alreadyReceived: true,
      };
    }

    if (
      shipment.status !== 'partially_received' &&
      shipment.status !== 'delivered'
    ) {
      await advanceShipmentIntakes(shipmentId);
    }

    /*
      Everything below runs after the reply. Each Confirm used to wait for the
      Zoho item sync, the owner's and partner's emails, Slack and the purchase
      holds: seconds per line on the scanner, which invited a second tap. None
      of it changes what was booked, and each step is logged if it fails. In
      this order: purchase holds before the orders waiting on the wine, so a
      bought-for allocation is served first.
    */
    const stockId = createdStock[0]?.stockId ?? null;
    const afterReceipt = async () => {
      const step = async (name: string, run: () => Promise<unknown>) => {
        try {
          await run();
        } catch (error) {
          logger.error(`[ReceiveShipmentItem] ${name} failed after receipt`, {
            lwin18,
            productName,
            error: error instanceof Error ? error.message : error,
          });
        }
      };

      await step('Zoho item sync', () =>
        findOrCreateWineItem({
          lwin18,
          productName,
          producer: producer ?? undefined,
          vintage: vintage ?? undefined,
          hsCode,
          countryOfOrigin,
          bottlesPerCase: actualBottlesPerCase,
          bottleSizeMl: actualBottleSizeMl,
        }),
      );

      // Tell the owner their wine has landed: the moment an owner most wants to hear from us
      await step('Owner arrival notice', () =>
        notifyOwnerOfArrival({
          ownerId: receivedOwnerId,
          productName,
          cases: casesReceived,
          bottles: casesReceived * actualBottlesPerCase,
          shipmentNumber: shipment.shipmentNumber,
          stockId,
          lwin18,
        }),
      );

      // The first case scanned means the shipment is here, whatever its status says
      await step('Partner landed notice', () => notifyPartnerOfShipment(shipmentId, 'landed'));
      await step('Slack announcement', () => announceShipment(shipmentId, 'landed'));

      // Bought wine does what its purchase said: reserve, hold, or raise the order.
      // Not for a wine added on the dock: the line it is filed under is another wine's purchase.
      if (!receivedItem.isAddedItem) {
        await step('Purchase landing', () =>
          landShipmentItems(
            shipmentId,
            [{ shipmentItemId: receivedItem.shipmentItemId, cases: casesReceived, bottlesPerCase: actualBottlesPerCase }],
            ctx.user,
          ),
        );
      }

      // Orders released before this wine landed: point their waiting lines at it and hold it
      await step('Waiting pick lists', () => resyncWaitingPickLists(lwin18));
    };
    after(afterReceipt);

    return {
      success: true,
      lwin18,
      productName,
      totalCases: casesReceived,
      stock: createdStock,
    };
  });

export default adminReceiveShipmentItem;
