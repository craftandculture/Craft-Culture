import { and, eq, gt, gte, notInArray, or, sql } from 'drizzle-orm';

import getLandedCostByWine from '@/app/_wms/data/getLandedCostByWine';
import db from '@/database/client';
import {
  wmsStock,
  wmsStockMovements,
  zohoInvoiceLineItems,
  zohoInvoices,
} from '@/database/schema';

import buildMarginReport from '../utils/buildMarginReport';
import buildStockAgeing from '../utils/buildStockAgeing';

const DAY = 24 * 60 * 60 * 1000;

/** Most invoice lines read in one report, so a long window cannot run away */
const LINE_LIMIT = 20000;

/**
 * Everything the Margins & Ageing screen shows
 *
 * - Margin: synced Zoho invoice lines (zoho_invoice_line_items, filled by the
 *   invoice sync) from the last `months`, costed at today's landed cost per
 *   bottle from the Pricing Manager's own functions.
 * - Ageing: every stock row on the shelf by owner and age, valued at landed,
 *   with the bottles picked for each owner in the last 90 days.
 *
 * Staff only: landed cost and every customer's margin.
 *
 * @param months - How many months of invoices to read
 * @param now - The moment to report at
 * @returns The margin report, the ageing report and what limited them
 */
const getMarginsReport = async (months: number, now = new Date()) => {
  const since = new Date(now.getTime() - months * 31 * DAY).toISOString().slice(0, 10);
  const pickSince = new Date(now.getTime() - 90 * DAY);

  const [lines, stock, picks, costs] = await Promise.all([
    db
      .select({
        invoiceNumber: zohoInvoices.invoiceNumber,
        invoiceDate: sql<string>`to_char(${zohoInvoices.invoiceDate}, 'YYYY-MM-DD')`,
        customerName: zohoInvoices.customerName,
        currency: sql<string>`COALESCE(${zohoInvoices.currencyCode}, 'USD')`,
        sku: zohoInvoiceLineItems.sku,
        name: zohoInvoiceLineItems.name,
        quantity: zohoInvoiceLineItems.quantity,
        rate: zohoInvoiceLineItems.rate,
        itemTotal: zohoInvoiceLineItems.itemTotal,
      })
      .from(zohoInvoiceLineItems)
      .innerJoin(zohoInvoices, eq(zohoInvoices.zohoInvoiceId, zohoInvoiceLineItems.zohoInvoiceId))
      .where(
        and(
          gte(zohoInvoices.invoiceDate, sql`${since}::date`),
          notInArray(zohoInvoices.status, ['void', 'draft']),
          gt(zohoInvoiceLineItems.quantity, 0),
          // owner headings on a consignment invoice come back as lines too
          or(
            sql`${zohoInvoiceLineItems.itemType} IS NULL`,
            sql`${zohoInvoiceLineItems.itemType} NOT ILIKE '%header%'`,
          ),
        ),
      )
      .limit(LINE_LIMIT),
    db
      .select({
        ownerId: wmsStock.ownerId,
        ownerName: wmsStock.ownerName,
        lwin18: wmsStock.lwin18,
        productName: wmsStock.productName,
        bottles: sql<number>`(${wmsStock.quantityCases} * GREATEST(COALESCE(${wmsStock.caseConfig}, 1), 1) + ${wmsStock.openBottles})::int`,
        since: sql<Date>`COALESCE(${wmsStock.receivedAt}, ${wmsStock.createdAt})`.mapWith(wmsStock.createdAt),
        notForSale: wmsStock.notForSale,
      })
      .from(wmsStock)
      .where(sql`${wmsStock.quantityCases} * GREATEST(COALESCE(${wmsStock.caseConfig}, 1), 1) + ${wmsStock.openBottles} > 0`),
    db
      .select({
        ownerId: wmsStockMovements.fromOwnerId,
        bottles: sql<number>`SUM(COALESCE(
          ${wmsStockMovements.quantityBottles},
          ABS(${wmsStockMovements.quantityCases}) * CASE
            WHEN split_part(${wmsStockMovements.lwin18}, '-', 3) ~ '^[0-9]+$'
            THEN GREATEST(split_part(${wmsStockMovements.lwin18}, '-', 3)::int, 1)
            ELSE 1 END
        ))::int`,
      })
      .from(wmsStockMovements)
      .where(and(eq(wmsStockMovements.movementType, 'pick'), gte(wmsStockMovements.performedAt, pickSince)))
      .groupBy(wmsStockMovements.fromOwnerId),
    getLandedCostByWine(),
  ]);

  const landed = new Map([...costs].map(([key, cost]) => [key, cost.landedPerBottle]));

  return {
    months,
    since,
    linesRead: lines.length,
    linesCapped: lines.length >= LINE_LIMIT,
    margin: buildMarginReport(
      lines.map((line) => ({ ...line, quantity: Number(line.quantity), rate: Number(line.rate) })),
      landed,
    ),
    ageing: buildStockAgeing(
      stock.map((row) => ({ ...row, bottles: Number(row.bottles), since: new Date(row.since) })),
      picks.map((row) => ({ ownerId: row.ownerId, bottles: Number(row.bottles) })),
      landed,
      now,
    ),
  };
};

export default getMarginsReport;
