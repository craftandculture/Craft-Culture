import { eq, inArray } from 'drizzle-orm';

import getInvoiceSyncState from '@/app/_zohoSalesOrders/data/getInvoiceSyncState';
import saveInvoiceSyncState from '@/app/_zohoSalesOrders/data/saveInvoiceSyncState';
import syncInvoiceLines from '@/app/_zohoSalesOrders/data/syncInvoiceLines';
import planInvoiceSync from '@/app/_zohoSalesOrders/utils/planInvoiceSync';
import pruneZohoInvoices from '@/app/_zohoSalesOrders/utils/pruneZohoInvoices';
import db from '@/database/client';
import { zohoInvoices } from '@/database/schema';
import hasPagedPastCutoff from '@/lib/zoho/hasPagedPastCutoff';
import { listInvoices } from '@/lib/zoho/invoices';
import logger from '@/utils/logger';

/**
 * Copy Zoho's invoices into the warehouse's invoice table
 *
 * One definition for the Refresh from Zoho buttons and the scheduled sync.
 * The scheduled copy on Trigger.dev was the sturdier of the two — it refuses
 * a malformed Zoho page, looks invoices up a page at a time, stops after five
 * failed writes in a row and reads invoice lines — so when Trigger.dev was
 * switched off in October 2026 its version became the one both now call.
 *
 * Incremental (audit M1, Dec 2026): listing every invoice 96 times a day
 * grew with the invoice count toward Zoho's 12,500-call daily cap. The first
 * run of each UTC day still lists everything (deleted invoices are only seen
 * as missing from a full listing); every other run pages newest-modified
 * first and stops once past the last run's start. Should Zoho ignore the
 * sort, hasPagedPastCutoff never says stop and the run lists everything.
 *
 * Throws when Zoho cannot be read, so a stalled sync is seen, not silent. The
 * caller checks Zoho is configured.
 *
 * @example
 *   const result = await syncInvoicesFromZoho();
 *   result.created; // new invoices this run
 *
 * @param options - `full: true` lists every invoice regardless of the cursor
 * @returns Counts, and the invoices removed as void or deleted in Zoho
 */
const syncInvoicesFromZoho = async (options?: { full?: boolean }) => {
  const startedAt = new Date();
  const state = await getInvoiceSyncState();
  const plan = planInvoiceSync(state, startedAt, options?.full);
  const results = { created: 0, updated: 0, errors: 0, removed: 0 };
  let page = 1;
  let hasMore = true;
  const seenIds = new Set<string>();
  const voidIds = new Set<string>();
  let consecutiveFailures = 0;
  // Invoices whose lines may need reading (Index 3.0)
  const forLines: { invoiceId: string; invoiceNumber: string; lastModified: string | null }[] = [];

  try {
    while (hasMore) {
      const result = await listInvoices(
        plan.full
          ? { page, perPage: 200 }
          : { page, perPage: 200, sortColumn: 'last_modified_time', sortOrder: 'D' },
      );

      // Guard against a malformed/error response shape (e.g. Zoho returns an
      // error body with no `invoices`/`page_context`). Surface it as a failed
      // run rather than crashing mid-loop or silently syncing nothing.
      if (!result || !Array.isArray(result.invoices) || !result.pageContext) {
        throw new Error(
          `Zoho invoices response malformed on page ${page} (missing invoices/page_context)`,
        );
      }

      // One read per page for which invoices are already held, not one per invoice
      const pageIds = result.invoices.map((inv) => inv.invoice_id);
      const heldRows = pageIds.length
        ? await db
            .select({ id: zohoInvoices.id, zohoInvoiceId: zohoInvoices.zohoInvoiceId })
            .from(zohoInvoices)
            .where(inArray(zohoInvoices.zohoInvoiceId, pageIds))
        : [];
      const heldByZohoId = new Map(heldRows.map((row) => [row.zohoInvoiceId, row.id]));

      for (const inv of result.invoices) {
        seenIds.add(inv.invoice_id);
        if (inv.status === 'void') voidIds.add(inv.invoice_id);
        if (inv.status === 'draft' || inv.status === 'void') continue;
        forLines.push({
          invoiceId: inv.invoice_id,
          invoiceNumber: inv.invoice_number,
          lastModified: inv.last_modified_time ?? null,
        });

        try {
          const existingId = heldByZohoId.get(inv.invoice_id);
          const existing = existingId ? { id: existingId } : undefined;

          const now = new Date();

          if (existing) {
            await db
              .update(zohoInvoices)
              .set({
                invoiceNumber: inv.invoice_number,
                customerName: inv.customer_name,
                status: inv.status,
                invoiceDate: new Date(inv.date),
                dueDate: inv.due_date ? new Date(inv.due_date) : null,
                referenceNumber: inv.reference_number ?? null,
                // What kind of invoice this is, in the business's own words —
                // CONSIGNMENT_CRURATED and its siblings live here
                subject: inv.subject ?? null,
                paymentTerms: inv.payment_terms_label ?? null,
                subTotal: inv.sub_total ?? 0,
                total: inv.total ?? 0,
                balance: inv.balance ?? 0,
                currencyCode: inv.currency_code,
                lastSyncAt: now,
                updatedAt: now,
              })
              .where(eq(zohoInvoices.id, existing.id));
            results.updated++;
          } else {
            const [created] = await db.insert(zohoInvoices).values({
              zohoInvoiceId: inv.invoice_id,
              invoiceNumber: inv.invoice_number,
              zohoCustomerId: inv.customer_id,
              customerName: inv.customer_name,
              status: inv.status,
              invoiceDate: new Date(inv.date),
              dueDate: inv.due_date ? new Date(inv.due_date) : null,
              referenceNumber: inv.reference_number ?? null,
              // What kind of invoice this is, in the business's own words —
              // CONSIGNMENT_CRURATED and its siblings live here
              subject: inv.subject ?? null,
              paymentTerms: inv.payment_terms_label ?? null,
              subTotal: inv.sub_total ?? 0,
              total: inv.total ?? 0,
              balance: inv.balance ?? 0,
              currencyCode: inv.currency_code,
              lastSyncAt: now,
            }).returning({ id: zohoInvoices.id });
            if (created) heldByZohoId.set(inv.invoice_id, created.id);
            results.created++;
          }
          consecutiveFailures = 0;
        } catch (error) {
          results.errors++;
          consecutiveFailures++;
          logger.error(`Failed to sync invoice ${inv.invoice_number}`, {
            error,
          });
          /*
            Five in a row is the database, not the invoices. On 25 Oct 2026 a
            stale DB password made every write fail slowly; each run then
            spent ~20 minutes failing 356 invoices one by one, runs piled up
            on the 10-minute schedule and exhausted the Trigger.dev budget.
          */
          if (consecutiveFailures >= 5) {
            throw new Error(
              `Zoho invoice sync stopped after ${consecutiveFailures} failed writes in a row: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        }
      }

      hasMore =
        result.pageContext.has_more_page &&
        !(plan.cutoff && hasPagedPastCutoff(result.invoices, plan.cutoff));
      page++;
    }
  } catch (error) {
    // Don't swallow — a fetch/token/parse failure must FAIL the run so
    // the caller surfaces it, rather than the sync silently
    // freezing (as it did for ~10 days in Jul 2026 while sales-order sync
    // kept working and the revenue KPIs quietly went stale).
    logger.error('Failed to fetch invoices from Zoho', { error });
    throw error;
  }

  // If every write failed, don't report a green run — fail loudly so the
  // outage is visible instead of the table freezing at its last good state.
  if (results.errors > 0 && results.created + results.updated === 0) {
    throw new Error(
      `Zoho invoice sync wrote nothing across ${results.errors} errors — failing run to surface the outage`,
    );
  }

  /*
    A full listing prunes void and deleted invoices (see pruneZohoInvoices).
    A partial one cannot tell deleted from unlisted, so it removes only the
    invoices Zoho has just reported as void.
  */
  let pruned: { removed: number; skipped: boolean; invoices: string[] };
  if (plan.full) {
    pruned = await pruneZohoInvoices({ seenIds, voidIds, db });
  } else if (voidIds.size > 0) {
    const gone = await db
      .delete(zohoInvoices)
      .where(inArray(zohoInvoices.zohoInvoiceId, [...voidIds]))
      .returning({ invoiceNumber: zohoInvoices.invoiceNumber });
    pruned = { removed: gone.length, skipped: false, invoices: gone.map((row) => row.invoiceNumber) };
  } else {
    pruned = { removed: 0, skipped: false, invoices: [] };
  }
  results.removed = pruned.removed;
  if (pruned.removed > 0) {
    logger.info('Removed void/deleted invoices', { invoices: pruned.invoices });
  }
  if (pruned.skipped) {
    logger.warn('Invoices missing from Zoho NOT removed — too many at once', {
      invoices: pruned.invoices,
    });
  }

  // Every page needed was read and written: move the cursor on
  await saveInvoiceSyncState({
    cursor: startedAt.toISOString(),
    fullSweepOn: plan.full ? startedAt.toISOString().slice(0, 10) : state?.fullSweepOn,
  });

  /*
    Invoice lines, for invoices new or changed since last read. Its own
    try: the balances above are what the team relies on every ten minutes,
    and a slow or failing line read must never hold them up.
  */
  try {
    const lines = await syncInvoiceLines({ invoices: forLines, db });
    logger.info('Zoho invoice lines read', lines);
  } catch (error) {
    logger.error('Zoho invoice lines not read this run', { error });
  }

  logger.info('Zoho invoice sync completed', { ...results, full: plan.full, pages: page - 1 });

  return { ...results, prunedInvoices: pruned.invoices, prunedSkipped: pruned.skipped };
};

export default syncInvoicesFromZoho;
