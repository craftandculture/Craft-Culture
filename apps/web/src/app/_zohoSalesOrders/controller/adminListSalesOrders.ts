/**
 * List Zoho Sales Orders
 *
 * Returns synced sales orders from Zoho Books with their status, item counts,
 * and the linked invoice number (resolved live from zohoInvoices by
 * reference_number = sales order number, so the invoice shows even before the
 * sync backfills the invoice_number column onto the order).
 */

import { desc, eq, gt, inArray, isNotNull, or } from 'drizzle-orm';

import getOwnerDeliveryOwners from '@/app/_cellar/data/getOwnerDeliveryOwners';
import dropHeldStock from '@/app/_wms/data/dropHeldStock';
import readOrderedPack from '@/app/_wms/utils/readOrderedPack';
import resolveRepackFromStock from '@/app/_wms/utils/resolveRepackFromStock';
import type { RepackStockRow } from '@/app/_wms/utils/resolveRepackFromStock';
import db from '@/database/client';
import {
  partners,
  wmsLocations,
  wmsStock,
  zohoInvoices,
  zohoSalesOrderItems,
  zohoSalesOrders,
} from '@/database/schema';
import { wmsOperatorProcedure } from '@/lib/trpc/procedures';

import isPickableZohoStatus from '../utils/isPickableZohoStatus';
const adminListSalesOrders = wmsOperatorProcedure.query(async () => {
  const orders = await db
    .select()
    .from(zohoSalesOrders)
    /*
      The order's own date, not when the sync happened to insert it. Those are
      not the same: an order raised on the 24th that syncs on the 31st was
      sorting above one raised on the 26th, so the list read as shuffled. The
      insert time stays as the tie-break for orders sharing a date.
    */
    .orderBy(desc(zohoSalesOrders.orderDate), desc(zohoSalesOrders.createdAt))
    .limit(100);

  // Batch-resolve the linked invoice for each order (reference_number = SO number)
  const orderNumbers = orders
    .map((order) => order.salesOrderNumber)
    .filter((n): n is string => Boolean(n));

  const invoices = orderNumbers.length
    ? await db
        .select({
          referenceNumber: zohoInvoices.referenceNumber,
          invoiceNumber: zohoInvoices.invoiceNumber,
          invoiceStatus: zohoInvoices.status,
        })
        .from(zohoInvoices)
        .where(inArray(zohoInvoices.referenceNumber, orderNumbers))
    : [];

  const invoiceByRef = new Map(
    invoices.map((invoice) => [invoice.referenceNumber, invoice]),
  );

  // Stock for the readiness flags below. Loaded ONCE for the whole list and
  // matched in memory — per-line queries would mean hundreds of round trips on
  // a list this page polls.
  const readyOrderIds = new Set(
    orders
      .filter(
        (order) =>
          order.status === 'synced' && isPickableZohoStatus(order.zohoStatus),
      )
      .map((order) => order.id),
  );

  const allStockRows = readyOrderIds.size
    ? await db
        .select({
          id: wmsStock.id,
          ownerId: wmsStock.ownerId,
          notForSale: wmsStock.notForSale,
          lwin18: wmsStock.lwin18,
          productName: wmsStock.productName,
          // The maker, which the order names and the product name does not
          producer: wmsStock.producer,
          vintage: wmsStock.vintage,
          caseConfig: wmsStock.caseConfig,
          quantityCases: wmsStock.quantityCases,
          availableCases: wmsStock.availableCases,
          openBottles: wmsStock.openBottles,
          locationCode: wmsLocations.locationCode,
        })
        .from(wmsStock)
        .leftJoin(wmsLocations, eq(wmsLocations.id, wmsStock.locationId))
        .where(or(gt(wmsStock.quantityCases, 0), gt(wmsStock.openBottles, 0)))
    : [];
  // Held wine is no order's stock but its owner's own delivery (SO-00337, 19 Dec 2026)
  const ownDeliveries = await getOwnerDeliveryOwners([...readyOrderIds]);
  const stockRows: RepackStockRow[] = await dropHeldStock(allStockRows);
  const stockRowsFor = async (orderId: string): Promise<RepackStockRow[]> => {
    const ownerId = ownDeliveries.get(orderId)?.ownerId;
    return ownerId ? dropHeldStock(allStockRows, { ownerId }) : stockRows;
  };

  // Partner logos for the order cards, loaded once and matched in memory: on
  // the Zoho contact first, else on the business name (as the pick list does).
  const logoPartners = await db
    .select({
      zohoContactId: partners.zohoContactId,
      businessName: partners.businessName,
      logoUrl: partners.logoUrl,
    })
    .from(partners)
    .where(isNotNull(partners.logoUrl));
  const logoByContact = new Map(
    logoPartners.filter((p) => p.zohoContactId).map((p) => [p.zohoContactId, p.logoUrl]),
  );
  const logoByName = new Map(
    logoPartners.map((p) => [p.businessName.toLowerCase(), p.logoUrl]),
  );

  // Fetch item counts for each order
  const ordersWithItems = await Promise.all(
    orders.map(async (order) => {
      const items = await db
        .select()
        .from(zohoSalesOrderItems)
        .where(eq(zohoSalesOrderItems.salesOrderId, order.id));

      const linkedInvoice = order.salesOrderNumber
        ? invoiceByRef.get(order.salesOrderNumber)
        : undefined;

      // Every line is `quantity` cases of its ordered pack format (from the
      // description, e.g. "3x75cl"). totalQuantity is the case count; bottleCount
      // is the true physical bottle total (quantity × bottles-per-case). The
      // "(Single Bottle)" name is just a Zoho product-code variant — ignored.
      let cases = 0;
      let bottleCount = 0;
      for (const item of items) {
        // The SKU before the description — see readOrderedPack. This card's
        // bottle count was the description's alone, so a corrected code in
        // Zoho left the total reading a twelfth of the order.
        const perCase = readOrderedPack(item.sku, item.description);
        cases += item.quantity;
        bottleCount += item.quantity * perCase;
      }

      // Readiness for the pick-list picker's filters: how many lines need a
      // case broken/combined, and how many can't be matched to stock at all —
      // the ones that would be released UNRESOLVED and stall on the floor.
      let repackLines = 0;
      let unmatchedLines = 0;
      if (readyOrderIds.has(order.id)) {
        const orderStock = await stockRowsFor(order.id);
        for (const item of items) {
          const repack = resolveRepackFromStock(orderStock, {
            name: item.name,
            sku: item.sku,
            description: item.description,
            quantity: item.quantity,
            unit: item.unit,
          });
          if (!repack.hasStock) unmatchedLines++;
          else if (repack.needsRepack) repackLines++;
        }
      }

      return {
        ...order,
        invoiceNumber: order.invoiceNumber ?? linkedInvoice?.invoiceNumber ?? null,
        invoiceStatus: linkedInvoice?.invoiceStatus ?? null,
        customerLogoUrl:
          (order.zohoCustomerId ? logoByContact.get(order.zohoCustomerId) : undefined) ??
          (order.customerName ? logoByName.get(order.customerName.toLowerCase()) : undefined) ??
          null,
        itemCount: items.length,
        totalQuantity: cases,
        bottleCount,
        repackLines,
        unmatchedLines,
      };
    }),
  );

  return ordersWithItems;
});

export default adminListSalesOrders;
