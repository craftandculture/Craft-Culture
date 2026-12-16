import { and, eq, inArray, sql } from 'drizzle-orm';

import getReleaseOwnerForZohoOrder from '@/app/_cellar/data/getReleaseOwnerForZohoOrder';
import { type HoldLine, type HoldShort, holdLines } from '@/app/_wms/utils/holdStockForSalesOrder';
import releaseLineHolds from '@/app/_wms/utils/releaseLineHolds';
import releaseStockReservations from '@/app/_wms/utils/releaseStockReservations';
import isZohoOrderGone from '@/app/_zohoSalesOrders/utils/isZohoOrderGone';
import {
  wmsStockReservations,
  zohoDraftHoldLines,
  zohoDraftHolds,
  zohoSalesOrderItems,
  zohoSalesOrders,
} from '@/database/schema';
import { getSalesOrder, listAllSalesOrdersByStatus } from '@/lib/zoho/salesOrders';
import type { ZohoSalesOrder } from '@/lib/zoho/types';

/*
  Drafts are held on request, not automatically: a draft can sit in Zoho for
  weeks or be abandoned, and holding every one would lock wine away from
  orders that are real. Someone who is building an order for a client asks
  for its wine to be held; the hold then follows the draft.
*/

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

type DraftLine = ZohoSalesOrder['line_items'][number] & { item_type?: string };

/** A line worth holding: a wine with a code and a quantity, not a heading */
const holdable = (line: DraftLine) => Boolean(line.sku) && line.quantity > 0 && !/header/i.test(line.item_type ?? '');

/**
 * Bring a hold's lines into line with the draft, then hold what is not held
 *
 * A line whose code, quantity, unit or pack text changed gives its cases back
 * and is held afresh; a removed line gives its cases back; a new line is
 * held. So the hold always matches what the client has on the draft now.
 */
const syncLines = async (outerDb: Db, hold: { id: string; salesOrderNumber: string }, remote: ZohoSalesOrder) => {
  /*
    One draft reconciled at a time (audit F5). The Hold button and the
    5-minute refresh both run this; without the lock both saw a new Zoho line
    as missing and inserted it twice (zoho_draft_hold_lines has no unique key
    on hold + Zoho line), and both held it. The transaction-scoped advisory
    lock serialises the line bookkeeping per draft hold. Holding itself runs
    after it commits: holdLines takes its own lock per line, and keeping stock
    rows locked for the whole draft would let two drafts deadlock.
  */
  const lines: HoldLine[] = await outerDb.transaction(async (db: Db) => {
    await db.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`hold:${hold.id}`}))`);

    const wanted = (remote.line_items as DraftLine[]).filter(holdable);
    const current: (typeof zohoDraftHoldLines.$inferSelect)[] = await db
      .select()
      .from(zohoDraftHoldLines)
      .where(eq(zohoDraftHoldLines.holdId, hold.id));
    const byZohoId = new Map(current.map((l) => [l.zohoLineItemId, l]));
    const wantedIds = new Set(wanted.map((l) => l.line_item_id));

    const gone = current.filter((l) => !wantedIds.has(l.zohoLineItemId));
    if (gone.length) {
      await releaseLineHolds({ db, orderItemIds: gone.map((l) => l.id), reason: 'Line removed from the draft' });
      await db.delete(zohoDraftHoldLines).where(inArray(zohoDraftHoldLines.id, gone.map((l) => l.id)));
    }

    for (const line of wanted) {
      const mine = byZohoId.get(line.line_item_id);
      const fields = {
        sku: line.sku ?? null,
        name: line.name,
        description: line.description ?? null,
        quantity: line.quantity,
        unit: line.unit ?? null,
      };

      if (!mine) {
        await db.insert(zohoDraftHoldLines).values({ holdId: hold.id, zohoLineItemId: line.line_item_id, ...fields });
        continue;
      }

      const changed =
        mine.sku !== fields.sku || mine.quantity !== fields.quantity || mine.unit !== fields.unit || mine.description !== fields.description;
      if (changed) {
        await releaseLineHolds({ db, orderItemIds: [mine.id], reason: 'Line changed on the draft' });
        await db.update(zohoDraftHoldLines).set({ ...fields, updatedAt: new Date() }).where(eq(zohoDraftHoldLines.id, mine.id));
      }
    }

    return db.select().from(zohoDraftHoldLines).where(eq(zohoDraftHoldLines.holdId, hold.id));
  });

  // A member's cellar release holds their own wine, held back from sale for them
  const releaseOwnerId = await getReleaseOwnerForZohoOrder({
    db: outerDb,
    zohoSalesOrderId: remote.salesorder_id,
    referenceNumber: remote.reference_number,
  });

  return holdLines({
    db: outerDb,
    orderType: 'zoho_draft',
    orderId: hold.id,
    orderNumber: hold.salesOrderNumber,
    lines,
    releaseOwnerId,
  });
};

/**
 * Hand a confirmed draft's holds to the synced sales order
 *
 * Each draft line passes its holds to the order line Zoho kept the same id
 * for, if it is still the same wine and quantity — so confirming an order
 * never holds its wine twice. A line that changed on the way gives its cases
 * back, and the order's own hold step takes it from there.
 *
 * @param params.zohoSalesOrderId - Zoho's id for the order
 * @param params.orderId - The synced zoho_sales_orders row
 * @returns Whether a draft hold was found and handed over
 */
export const adoptDraftHolds = async ({ db, zohoSalesOrderId, orderId }: { db: Db; zohoSalesOrderId: string; orderId: string }) => {
  const [hold] = await db
    .select()
    .from(zohoDraftHolds)
    .where(and(eq(zohoDraftHolds.zohoSalesOrderId, zohoSalesOrderId), eq(zohoDraftHolds.status, 'active')));
  if (!hold) return { adopted: false };

  const [order] = await db.select({ number: zohoSalesOrders.salesOrderNumber }).from(zohoSalesOrders).where(eq(zohoSalesOrders.id, orderId));
  const [draftLines, orderLines] = await Promise.all([
    db.select().from(zohoDraftHoldLines).where(eq(zohoDraftHoldLines.holdId, hold.id)),
    db.select().from(zohoSalesOrderItems).where(eq(zohoSalesOrderItems.salesOrderId, orderId)),
  ]);

  for (const line of draftLines as (typeof zohoDraftHoldLines.$inferSelect)[]) {
    const match = (orderLines as (typeof zohoSalesOrderItems.$inferSelect)[]).find(
      (o) => o.zohoLineItemId === line.zohoLineItemId && o.sku === line.sku && o.quantity === line.quantity,
    );

    if (match) {
      await db
        .update(wmsStockReservations)
        .set({ orderType: 'zoho', orderId, orderItemId: match.id, orderNumber: order?.number ?? hold.salesOrderNumber, updatedAt: new Date() })
        .where(and(eq(wmsStockReservations.orderItemId, line.id), eq(wmsStockReservations.status, 'active')));
    } else {
      await releaseLineHolds({ db, orderItemIds: [line.id], reason: 'Line changed when the draft was confirmed' });
    }
  }

  await db
    .update(zohoDraftHolds)
    .set({ status: 'confirmed', statusReason: `Confirmed as ${order?.number ?? hold.salesOrderNumber}`, updatedAt: new Date() })
    .where(eq(zohoDraftHolds.id, hold.id));

  return { adopted: true };
};

/**
 * Re-read a held draft from Zoho and bring its hold up to date
 *
 * Still a draft: lines reconciled and held. Voided or deleted: everything
 * released. Confirmed: handed to the synced order if it is in, otherwise left
 * until the sync brings it in (which hands it over then).
 *
 * @param params.holdId - The draft hold
 * @returns What happened, and any lines short of stock
 */
export const refreshDraftHold = async ({ db, holdId }: { db: Db; holdId: string }) => {
  const [hold] = await db.select().from(zohoDraftHolds).where(eq(zohoDraftHolds.id, holdId));
  if (!hold || hold.status !== 'active') return { outcome: 'inactive' as const, short: [] as HoldShort[] };

  let remote: ZohoSalesOrder | null = null;
  try {
    remote = await getSalesOrder(hold.zohoSalesOrderId);
  } catch (error) {
    if (!isZohoOrderGone(error)) return { outcome: 'unreachable' as const, short: [] as HoldShort[] };
  }

  const release = async (reason: string) => {
    await releaseStockReservations({ db, orderType: 'zoho_draft', orderId: hold.id, reason });
    await db.update(zohoDraftHolds).set({ status: 'released', statusReason: reason, updatedAt: new Date() }).where(eq(zohoDraftHolds.id, hold.id));
  };

  if (!remote) {
    await release('Draft deleted in Zoho');
    return { outcome: 'released' as const, short: [] as HoldShort[] };
  }
  if (remote.status === 'void') {
    await release('Order voided in Zoho');
    return { outcome: 'released' as const, short: [] as HoldShort[] };
  }

  if (remote.status !== 'draft') {
    const [synced] = await db
      .select({ id: zohoSalesOrders.id })
      .from(zohoSalesOrders)
      .where(eq(zohoSalesOrders.zohoSalesOrderId, hold.zohoSalesOrderId));
    if (synced) {
      await adoptDraftHolds({ db, zohoSalesOrderId: hold.zohoSalesOrderId, orderId: synced.id });
      return { outcome: 'confirmed' as const, short: [] as HoldShort[] };
    }
    return { outcome: 'awaiting_sync' as const, short: [] as HoldShort[] };
  }

  const result = await syncLines(db, hold, remote);
  await db
    .update(zohoDraftHolds)
    .set({ customerName: remote.customer_name, lastRefreshedAt: new Date(), updatedAt: new Date() })
    .where(eq(zohoDraftHolds.id, hold.id));

  return { outcome: 'held' as const, short: result.short };
};

/**
 * Start holding a draft's wine, or refresh the hold if one is already running
 *
 * @param params.remote - The draft as Zoho returns it
 * @param params.userId - Who asked for the hold
 */
export const startDraftHold = async ({ db, remote, userId }: { db: Db; remote: ZohoSalesOrder; userId: string }) => {
  const [existing] = await db.select().from(zohoDraftHolds).where(eq(zohoDraftHolds.zohoSalesOrderId, remote.salesorder_id));

  let holdId: string;
  if (existing) {
    holdId = existing.id;
    await db
      .update(zohoDraftHolds)
      .set({ status: 'active', statusReason: null, salesOrderNumber: remote.salesorder_number, customerName: remote.customer_name, updatedAt: new Date() })
      .where(eq(zohoDraftHolds.id, holdId));
  } else {
    const [row] = await db
      .insert(zohoDraftHolds)
      .values({
        zohoSalesOrderId: remote.salesorder_id,
        salesOrderNumber: remote.salesorder_number,
        customerName: remote.customer_name,
        createdBy: userId,
      })
      .returning({ id: zohoDraftHolds.id });
    holdId = row.id;
  }

  const result = await syncLines(db, { id: holdId, salesOrderNumber: remote.salesorder_number }, remote);
  await db.update(zohoDraftHolds).set({ lastRefreshedAt: new Date() }).where(eq(zohoDraftHolds.id, holdId));

  return { holdId, ...result };
};

/** Release a draft hold by hand, giving every case back */
export const releaseDraftHold = async ({ db, holdId, reason }: { db: Db; holdId: string; reason: string }) => {
  const released = await releaseStockReservations({ db, orderType: 'zoho_draft', orderId: holdId, reason });
  await db.update(zohoDraftHolds).set({ status: 'released', statusReason: reason, updatedAt: new Date() }).where(eq(zohoDraftHolds.id, holdId));
  return released;
};

/** Bring every active draft hold up to date; one that fails is left for next time */
export const refreshAllDraftHolds = async ({ db }: { db: Db }) => {
  const active: { id: string; zohoSalesOrderId: string; lastRefreshedAt: Date | null }[] = await db
    .select({
      id: zohoDraftHolds.id,
      zohoSalesOrderId: zohoDraftHolds.zohoSalesOrderId,
      lastRefreshedAt: zohoDraftHolds.lastRefreshedAt,
    })
    .from(zohoDraftHolds)
    .where(eq(zohoDraftHolds.status, 'active'));

  if (active.length === 0) return { refreshed: 0, active: 0 };

  /*
    One listing of Zoho's drafts instead of one fetch per held draft. Every
    held draft was re-read on every 5-minute sync, changed or not: 18 drafts
    on 28 Nov 2026, about 5,000 calls a day, which used up Zoho's 10,000 daily
    limit and blocked the order desk. Now a draft is re-read only when Zoho
    edited it since our last read, or when it has left the draft list
    (confirmed, voided or deleted). Should the listing fail, nothing is
    re-read this run; the next sync tries again.
  */
  let drafts: ZohoSalesOrder[];
  try {
    drafts = await listAllSalesOrdersByStatus('draft');
  } catch {
    return { refreshed: 0, active: active.length };
  }
  const draftById = new Map(drafts.map((draft) => [draft.salesorder_id, draft]));
  const due = active.filter((hold) => {
    const draft = draftById.get(hold.zohoSalesOrderId);
    if (!draft) return true;
    if (!hold.lastRefreshedAt) return true;
    return new Date(draft.last_modified_time).getTime() > hold.lastRefreshedAt.getTime();
  });

  let refreshed = 0;
  for (const { id } of due) {
    try {
      await refreshDraftHold({ db, holdId: id });
      refreshed += 1;
    } catch {
      // Next refresh tries again
    }
  }
  return { refreshed, active: active.length };
};
