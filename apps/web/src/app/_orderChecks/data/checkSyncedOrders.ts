import { asc, eq } from 'drizzle-orm';

import postWarehouseSlack from '@/app/_wms/utils/postWarehouseSlack';
import db from '@/database/client';
import { settings, zohoSalesOrderItems, zohoSalesOrders } from '@/database/schema';
import escapeSlackText from '@/lib/slack/escapeSlackText';
import { listSalesOrders } from '@/lib/zoho/salesOrders';
import logger from '@/utils/logger';

import checkDocument from './checkDocument';
import { type CheckDocument, salesOrderDocument } from './fetchCheckDocument';
import loadCheckContext from './loadCheckContext';

/** Where the check remembers which version of each order it has looked at */
const SEEN_KEY = 'order_check_seen';

/** Orders remembered; the oldest are forgotten beyond this */
const MAX_SEEN = 1000;

/** Drafts read from Zoho per run, newest first; each is a Zoho call */
const DRAFTS_PER_RUN = 10;

/** Orders checked per run, so a backlog cannot stretch the sync */
const CHECKS_PER_RUN = 25;

export interface SyncedOrderRef {
  zohoSalesOrderId: string;
  salesOrderNumber: string;
  /** Zoho's last_modified_time: a new value is a new version to check */
  lastModified: string;
}

/** A synced sales order, read from our copy so no Zoho call is spent on it */
const storedDocument = async (zohoSalesOrderId: string): Promise<CheckDocument | null> => {
  const [order] = await db
    .select()
    .from(zohoSalesOrders)
    .where(eq(zohoSalesOrders.zohoSalesOrderId, zohoSalesOrderId))
    .limit(1);
  if (!order) return null;

  const items = await db
    .select()
    .from(zohoSalesOrderItems)
    .where(eq(zohoSalesOrderItems.salesOrderId, order.id))
    .orderBy(asc(zohoSalesOrderItems.createdAt));

  return {
    kind: 'sales_order',
    number: order.salesOrderNumber,
    customerName: order.customerName ?? '',
    status: order.zohoStatus ?? '',
    date: order.orderDate ? order.orderDate.toISOString().slice(0, 10) : null,
    currency: order.currencyCode ?? 'USD',
    total: order.total ?? null,
    reference: order.referenceNumber?.trim() || null,
    zohoId: order.zohoSalesOrderId,
    lines: items.map((item) => ({
      name: item.name,
      description: item.description,
      sku: item.sku,
      rate: item.rate,
      quantity: item.quantity,
      unit: item.unit,
      itemTotal: item.itemTotal,
    })),
  };
};

/**
 * Run the order checks on every new or changed Zoho order, and say when one fails
 *
 * The Order Check screen only ran when somebody opened it, so a wrong code,
 * a missing price, a price off the list or an order for wine we do not have
 * reached the client unless someone thought to look. The Zoho sync now runs
 * the same checks (checkDocument) on each sales order it created or saw
 * change, and on the newest drafts, and posts the ones with errors or
 * warnings to #warehouse-activity.
 *
 * Once per order per change: the version checked (Zoho's last modified time)
 * is remembered in settings, so an order is posted again only when it is
 * edited. The first run only remembers, so the channel does not open with
 * every draft at once.
 *
 * Never throws: the sync it rides on must not be stopped by a check.
 *
 * @example
 *   await checkSyncedOrders(changed);
 *
 * @param synced - The sales orders this sync created or saw change
 * @returns How many were checked and posted
 */
const checkSyncedOrders = async (synced: SyncedOrderRef[]) => {
  try {
    const [seenRow] = await db
      .select({ value: settings.value })
      .from(settings)
      .where(eq(settings.key, SEEN_KEY))
      .limit(1);

    const firstRun = !seenRow;
    let seen: Record<string, string> = {};
    try {
      seen = seenRow ? (JSON.parse(seenRow.value) as Record<string, string>) : {};
    } catch {
      seen = {};
    }

    const drafts = await listSalesOrders({
      status: 'draft',
      sortColumn: 'last_modified_time',
      sortOrder: 'D',
      perPage: DRAFTS_PER_RUN,
    })
      .then((result) =>
        (result.salesOrders ?? []).slice(0, DRAFTS_PER_RUN).map((order) => ({
          zohoSalesOrderId: order.salesorder_id,
          salesOrderNumber: order.salesorder_number,
          lastModified: String(order.last_modified_time ?? ''),
          draft: true,
        })),
      )
      .catch((error: unknown) => {
        logger.warn('[order-check] Could not list Zoho drafts', {
          error: error instanceof Error ? error.message : String(error),
        });
        return [];
      });

    const due = [
      ...synced.map((order) => ({ ...order, draft: false })),
      ...drafts,
    ]
      .filter((order) => seen[order.zohoSalesOrderId] !== order.lastModified)
      .slice(0, CHECKS_PER_RUN);

    if (due.length === 0) return { checked: 0, posted: 0 };

    const failing: string[] = [];

    if (!firstRun) {
      const context = await loadCheckContext();

      // One at a time: drafts are Zoho calls, and Zoho rate-limits bursts
      for (const order of due) {
        try {
          const doc = order.draft
            ? await salesOrderDocument(order.zohoSalesOrderId)
            : await storedDocument(order.zohoSalesOrderId);
          if (!doc) continue;

          const result = await checkDocument(doc, context);
          if (result.counts.error === 0 && result.counts.warning === 0) continue;

          const issues = [
            ...result.documentIssues.map((issue) => issue.message),
            ...result.lines.flatMap((line) =>
              line.issues
                .filter((issue) => issue.level !== 'info')
                .map((issue) => `line ${line.index + 1} ${line.name}: ${issue.message}`),
            ),
          ];

          failing.push(
            `*${escapeSlackText(doc.number)}*${order.draft ? ' (draft)' : ''} ${escapeSlackText(doc.customerName)}: ` +
              `${result.counts.error} error${result.counts.error === 1 ? '' : 's'}, ` +
              `${result.counts.warning} warning${result.counts.warning === 1 ? '' : 's'}\n` +
              issues
                .slice(0, 6)
                .map((issue) => `  • ${escapeSlackText(issue)}`)
                .join('\n') +
              (issues.length > 6 ? `\n  • and ${issues.length - 6} more: open Order Check` : ''),
          );
        } catch (error) {
          logger.warn('[order-check] Could not check an order', {
            salesOrderNumber: order.salesOrderNumber,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }

    if (failing.length > 0) {
      await postWarehouseSlack(
        `:mag: *Order check* found problems on ${failing.length} order${failing.length === 1 ? '' : 's'}\n${failing.join('\n')}`,
      );
    }

    /* Remembered whether it passed or failed, so a version is posted once */
    for (const order of due) seen[order.zohoSalesOrderId] = order.lastModified;
    const kept = Object.entries(seen)
      .sort(([, a], [, b]) => (a < b ? 1 : a > b ? -1 : 0))
      .slice(0, MAX_SEEN);
    const value = JSON.stringify(Object.fromEntries(kept));

    await db
      .insert(settings)
      .values({ key: SEEN_KEY, value })
      .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });

    return { checked: firstRun ? 0 : due.length, posted: failing.length };
  } catch (error) {
    logger.error('[order-check] Automatic order check failed', {
      error: error instanceof Error ? error.message : String(error),
    });
    return { checked: 0, posted: 0 };
  }
};

export default checkSyncedOrders;
