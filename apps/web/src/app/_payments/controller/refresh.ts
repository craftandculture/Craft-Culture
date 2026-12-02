import { max } from 'drizzle-orm';

import syncInvoicesFromZoho from '@/app/_zohoSalesOrders/data/syncInvoicesFromZoho';
import db from '@/database/client';
import { zohoBills, zohoInvoices } from '@/database/schema';
import { staffAdminProcedure } from '@/lib/trpc/procedures';

import syncOpenBills from '../data/syncOpenBills';

/** Zoho's daily allowance has run out before; a click inside this is skipped */
const MIN_GAP_MS = 5 * 60 * 1000;

/**
 * Pull invoices and open bills from Zoho now, unless they were pulled in the
 * last five minutes
 *
 * The gap is judged from the stored sync times, not from memory, so it holds
 * across every server instance and every person pressing the button.
 *
 * @example
 *   const result = await trpcClient.payments.refresh.mutate();
 */
const refresh = staffAdminProcedure.mutation(async () => {
  const [[inv], [bill]] = await Promise.all([
    db.select({ at: max(zohoInvoices.lastSyncAt) }).from(zohoInvoices),
    db.select({ at: max(zohoBills.lastSyncAt) }).from(zohoBills),
  ]);
  const fresh = (at: Date | null | undefined) => !!at && Date.now() - at.getTime() < MIN_GAP_MS;

  const invoices = fresh(inv?.at) ? 'recent' : await syncInvoicesFromZoho();
  const bills = fresh(bill?.at) ? 'recent' : await syncOpenBills();

  return { invoices, bills };
});

export default refresh;
