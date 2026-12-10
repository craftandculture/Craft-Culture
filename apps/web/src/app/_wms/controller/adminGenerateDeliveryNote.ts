import { TRPCError } from '@trpc/server';
import { eq, inArray } from 'drizzle-orm';
import { z } from 'zod';

import db from '@/database/client';
import {
  wmsDeliveryNotes,
  wmsDispatchBatchOrders,
  wmsDispatchBatches,
  zohoInvoices,
  zohoSalesOrderItems,
  zohoSalesOrders,
} from '@/database/schema';
import { putPrivateFile } from '@/lib/blob/privateFiles';
import { wmsOperatorProcedure } from '@/lib/trpc/procedures';

import { isSingleLwin18 } from '../utils/describeStockQuantity';
import generateDeliveryNoteNumber from '../utils/generateDeliveryNoteNumber';
import renderDeliveryNotePDF from '../utils/renderDeliveryNotePDF';

/**
 * Generate a delivery note for a dispatch batch
 *
 * Creates a delivery note record, generates a PDF, uploads to storage,
 * and links the orders in the batch to the delivery note.
 *
 * @example
 *   await trpcClient.wms.admin.dispatch.generateDeliveryNote.mutate({
 *     batchId: "uuid",
 *   });
 */
const adminGenerateDeliveryNote = wmsOperatorProcedure
  .input(
    z.object({
      batchId: z.string().uuid(),
    }),
  )
  .mutation(async ({ input, ctx }) => {
    const { batchId } = input;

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

    // Get orders in batch
    const batchOrders = await db
      .select({
        id: wmsDispatchBatchOrders.id,
        orderId: wmsDispatchBatchOrders.orderId,
        orderNumber: wmsDispatchBatchOrders.orderNumber,
        deliveryNoteId: wmsDispatchBatchOrders.deliveryNoteId,
      })
      .from(wmsDispatchBatchOrders)
      .where(eq(wmsDispatchBatchOrders.batchId, batchId));

    // Filter orders that don't have a delivery note
    const ordersWithoutDN = batchOrders.filter((o) => !o.deliveryNoteId);

    if (ordersWithoutDN.length === 0) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'All orders in this batch already have delivery notes',
      });
    }

    // Get Zoho order details for the orders
    const orderIds = ordersWithoutDN.map((o) => o.orderId);

    // Get all Zoho orders using individual queries (simpler than dynamic IN clause)
    const allZohoOrders: Array<{
      id: string;
      salesOrderNumber: string;
      customerName: string;
    }> = [];

    for (const orderId of orderIds) {
      const [order] = await db
        .select({
          id: zohoSalesOrders.id,
          salesOrderNumber: zohoSalesOrders.salesOrderNumber,
          customerName: zohoSalesOrders.customerName,
        })
        .from(zohoSalesOrders)
        .where(eq(zohoSalesOrders.id, orderId));

      if (order) {
        allZohoOrders.push(order);
      }
    }

    // Look up invoice numbers for the orders
    const soNumbers = allZohoOrders.map((o) => o.salesOrderNumber);
    const invoiceLookup =
      soNumbers.length > 0
        ? await db
            .select({
              referenceNumber: zohoInvoices.referenceNumber,
              invoiceNumber: zohoInvoices.invoiceNumber,
            })
            .from(zohoInvoices)
            .where(inArray(zohoInvoices.referenceNumber, soNumbers))
        : [];

    const invoiceMap = new Map(
      invoiceLookup.map((inv) => [inv.referenceNumber, inv.invoiceNumber]),
    );

    // Get items for each order
    const ordersWithItems = await Promise.all(
      allZohoOrders.map(async (order) => {
        const items = await db
          .select({
            name: zohoSalesOrderItems.name,
            sku: zohoSalesOrderItems.sku,
            quantity: zohoSalesOrderItems.quantity,
            unit: zohoSalesOrderItems.unit,
            lwin18: zohoSalesOrderItems.lwin18,
          })
          .from(zohoSalesOrderItems)
          .where(eq(zohoSalesOrderItems.salesOrderId, order.id));

        // The line's unit was selected and then ignored, so a line of three
        // bottles added three to the case count on the note the driver hands
        // over. Cases and bottles are different things and only one of them
        // belongs in a case total.
        /*
          Zoho sends every line as "Case", so a single bottle is also known by
          its code's pack (01).
        */
        const isBottleLine = (item: { unit: string | null; lwin18: string | null }) =>
          /^bottle|btl/i.test((item.unit ?? '').trim()) ||
          isSingleLwin18(item.lwin18);

        const totalCases = items.reduce(
          (sum, item) => sum + (isBottleLine(item) ? 0 : item.quantity),
          0,
        );
        const looseBottles = items.reduce(
          (sum, item) => sum + (isBottleLine(item) ? item.quantity : 0),
          0,
        );

        return {
          orderNumber: invoiceMap.get(order.salesOrderNumber) ?? order.salesOrderNumber,
          customerName: order.customerName,
          itemCount: items.length,
          totalCases,
          /** Bottle-unit lines, kept apart so the case count stays a case count */
          looseBottles,
          /* The unit printed beside each quantity */
          items: items.map((item) => ({
            ...item,
            unit: isBottleLine(item) ? 'Bottles' : 'Cases',
          })),
        };
      }),
    );

    // Generate delivery note number
    const deliveryNoteNumber = await generateDeliveryNoteNumber();
    const generatedAt = new Date();

    // Calculate totals
    const totalCases = ordersWithItems.reduce((sum, o) => sum + o.totalCases, 0);

    // Generate PDF
    const pdfBuffer = await renderDeliveryNotePDF({
      deliveryNote: {
        deliveryNoteNumber,
        generatedAt,
      },
      batch: {
        batchNumber: batch.batchNumber,
        distributorName: batch.distributorName,
        orderCount: ordersWithoutDN.length,
        totalCases,
        palletCount: batch.palletCount ?? 1,
        notes: batch.notes,
      },
      orders: ordersWithItems,
    });

    // Upload PDF to Vercel Blob
    const blobFilename = `wms/delivery-notes/${batchId}/${deliveryNoteNumber}.pdf`;
    const blob = await putPrivateFile(blobFilename, pdfBuffer, 'application/pdf');

    // Create delivery note record
    const [deliveryNote] = await db
      .insert(wmsDeliveryNotes)
      .values({
        deliveryNoteNumber,
        batchId,
        orderCount: ordersWithoutDN.length,
        totalCases,
        generatedAt,
        generatedBy: ctx.user.id,
        pdfUrl: blob.url,
      })
      .returning();

    // Link orders to delivery note
    for (const order of ordersWithoutDN) {
      await db
        .update(wmsDispatchBatchOrders)
        .set({
          deliveryNoteId: deliveryNote!.id,
          updatedAt: new Date(),
        })
        .where(eq(wmsDispatchBatchOrders.id, order.id));
    }

    return {
      success: true,
      deliveryNote: {
        id: deliveryNote!.id,
        deliveryNoteNumber,
        pdfUrl: blob.url,
        orderCount: ordersWithoutDN.length,
        totalCases,
      },
    };
  });

export default adminGenerateDeliveryNote;
