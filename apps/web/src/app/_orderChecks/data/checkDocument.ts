import { and, eq, or, sql } from 'drizzle-orm';

import { PEGGED } from '@/app/_logistics/utils/resolveFxToUsd';
import { pcoNumberInReference } from '@/app/_privateClientOrders/utils/warehouseStockStage';
import getOrderStockOwner from '@/app/_wms/data/getOrderStockOwner';
import lwinPakKey from '@/app/_wms/utils/lwinPakKey';
import db from '@/database/client';
import {
  privateClientOrders,
  wmsStock,
  wmsStockReservations,
  zohoDraftHolds,
  zohoSalesOrders,
} from '@/database/schema';

import type { CheckDocument } from './fetchCheckDocument';
import { type CheckOwner, type LoadedCheckContext, freeBottlesFor } from './loadCheckContext';
import checkOrderLines from '../utils/checkOrderLines';

/**
 * Whose wine an order may be filled from, read off its reference
 *
 * The rules release and pick already follow: a consignment reference
 * (`CONSIGNMENT_CRURATED`) is that owner's wine only (getOrderStockOwner); a
 * PCO number belonging to a member's own delivery is that member's wine,
 * their held bottles included. Anything else may take any owner's free wine.
 *
 * @example
 *   await resolveCheckOwner('CONSIGNMENT_CRURATED'); // { ownerId, ownDelivery: false }
 *
 * @param reference - The document's reference
 * @param ownDeliveryOwnerId - Already known for a PCO
 * @returns The owner, or null when the order names none
 */
export const resolveCheckOwner = async (
  reference: string | null,
  ownDeliveryOwnerId?: string | null,
): Promise<CheckOwner | null> => {
  if (ownDeliveryOwnerId) return { ownerId: ownDeliveryOwnerId, ownDelivery: true };

  const consignment = await getOrderStockOwner({ db, referenceNumber: reference });
  if (consignment) return { ownerId: consignment.ownerId, ownDelivery: false };

  const pcoNumber = reference?.match(/PCO-\d{4}-\d+/i)?.[0]?.toUpperCase();
  if (!pcoNumber) return null;

  const [delivery] = await db
    .select({ ownerId: privateClientOrders.partnerId })
    .from(privateClientOrders)
    .where(
      and(
        eq(privateClientOrders.orderNumber, pcoNumber),
        eq(privateClientOrders.orderKind, 'owner_delivery'),
      ),
    )
    .limit(1);

  return delivery?.ownerId ? { ownerId: delivery.ownerId, ownDelivery: true } : null;
};

/** Zoho statuses past the point where stock is still to be found */
const STOCK_SETTLED = new Set(['invoiced', 'partially_invoiced', 'closed', 'void']);

/**
 * Bottles already held for this very order, by wine
 *
 * Held stock is not available, so an order whose own holds were taken (the
 * sync holds a new order's wine at once) would otherwise read as short of
 * the very bottles set aside for it. They count towards it, as theirs.
 *
 * @param doc - The document, with its Zoho or PCO id
 * @returns lwinPakKey → bottles held for it
 */
const ownHeldBottles = async (doc: CheckDocument) => {
  const holders: { orderType: string; orderId: string }[] = [];

  if (doc.pcoId) holders.push({ orderType: 'pco', orderId: doc.pcoId });

  if (doc.zohoId) {
    const [stored, drafts] = await Promise.all([
      db
        .select({ id: zohoSalesOrders.id })
        .from(zohoSalesOrders)
        .where(eq(zohoSalesOrders.zohoSalesOrderId, doc.zohoId)),
      db
        .select({ id: zohoDraftHolds.id })
        .from(zohoDraftHolds)
        .where(eq(zohoDraftHolds.zohoSalesOrderId, doc.zohoId)),
    ]);
    for (const row of stored) holders.push({ orderType: 'zoho', orderId: row.id });
    for (const row of drafts) holders.push({ orderType: 'zoho_draft', orderId: row.id });
  }

  const held = new Map<string, number>();
  if (holders.length === 0) return held;

  const rows = await db
    .select({
      key: sql<string>`${lwinPakKey(wmsStock.lwin18)}`,
      bottles: sql<number>`sum(coalesce(${wmsStockReservations.quantityBottles}, ${wmsStockReservations.quantityCases} * coalesce(${wmsStock.caseConfig}, 1)))::int`,
    })
    .from(wmsStockReservations)
    .innerJoin(wmsStock, eq(wmsStock.id, wmsStockReservations.stockId))
    .where(
      and(
        eq(wmsStockReservations.status, 'active'),
        or(
          ...holders.map((holder) =>
            and(
              eq(wmsStockReservations.orderType, holder.orderType),
              eq(wmsStockReservations.orderId, holder.orderId),
            ),
          ),
        ),
      ),
    )
    .groupBy(sql`1`);

  for (const row of rows) {
    if (row.bottles > 0) held.set(row.key, row.bottles);
  }

  return held;
};

/**
 * Run the order checks on one document, with the stock it may take
 *
 * One definition for the Order Check screen, the drafts list and the check
 * the Zoho sync runs on every new or changed order.
 *
 * @example
 *   const result = await checkDocument(doc, await loadCheckContext());
 *
 * @param doc - The document and its lines
 * @param context - From loadCheckContext, shared across documents
 * @returns The line-by-line result
 */
const checkDocument = async (doc: CheckDocument, context: LoadedCheckContext) => {
  /*
    An invoice, or an order already invoiced, has had its wine picked: whether
    the warehouse could fill it again is not the question.
  */
  const checkStock = doc.kind !== 'invoice' && !STOCK_SETTLED.has(doc.status);

  const freeBottles = checkStock
    ? freeBottlesFor(context, await resolveCheckOwner(doc.reference, doc.ownDeliveryOwnerId))
    : undefined;

  if (freeBottles) {
    for (const [key, bottles] of await ownHeldBottles(doc)) {
      freeBottles.set(key, (freeBottles.get(key) ?? 0) + bottles);
    }
  }

  return checkOrderLines(doc.lines, {
    listPerBottle: context.listPerBottle,
    stockBottles: context.stockBottles,
    freeBottles,
    inboundBottles: context.inboundBottles,
    checkStock,
    currency: doc.currency,
    toUsd: PEGGED[doc.currency] ?? null,
    // A PCO line holds C&C's cost, not the price the client is billed
    comparePrices: doc.kind !== 'pco',
    compareAboveList: !pcoNumberInReference(doc.reference),
  });
};

export default checkDocument;
