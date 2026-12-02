import { and, gt, notInArray } from 'drizzle-orm';

import upsertZohoBill from '@/app/_distribution/data/upsertZohoBill';
import db from '@/database/client';
import { zohoBills } from '@/database/schema';
import { getBill, listBills } from '@/lib/zoho/bills';
import { isZohoConfigured } from '@/lib/zoho/client';
import type { ZohoBill } from '@/lib/zoho/types';
import logger from '@/utils/logger';

/** Pages per status; open bills run to a page or two, so this is a fuse */
const MAX_PAGES = 5;

/** Bills we held as unpaid but Zoho no longer lists as open, re-read per run */
const MAX_REREADS = 25;

/**
 * Keep zoho_bills current for what we still owe, cheaply
 *
 * Reads only the bills Zoho lists as open, overdue or part-paid (one page
 * each, usually) instead of every bill ever entered, because Zoho's daily
 * API allowance has run out twice. A bill we held as unpaid that is no
 * longer in those lists has been paid or voided since: each is read once
 * to record its new balance, so it leaves the Payments screen.
 *
 * @example
 *   const result = await syncOpenBills(); // { open: 12, reread: 1, calls: 4 }
 *
 * @returns How many open bills were stored, how many were re-read, and how
 *   many Zoho calls it took
 */
const syncOpenBills = async () => {
  if (!isZohoConfigured()) {
    return { skipped: true as const, reason: 'not_configured' };
  }

  const open = new Map<string, ZohoBill>();
  let calls = 0;

  for (const status of ['open', 'overdue', 'partially_paid'] as const) {
    let page = 1;
    let more = true;

    while (more && page <= MAX_PAGES) {
      const result = await listBills({ status, page, perPage: 200 });
      calls += 1;

      for (const bill of result.bills) {
        open.set(bill.bill_id, bill);
      }

      more = result.pageContext?.has_more_page ?? false;
      page += 1;
    }
  }

  for (const bill of open.values()) {
    await upsertZohoBill(bill);
  }

  const openIds = [...open.keys()];
  const stale = await db
    .select({ zohoBillId: zohoBills.zohoBillId })
    .from(zohoBills)
    .where(
      openIds.length
        ? and(gt(zohoBills.balance, 0), notInArray(zohoBills.zohoBillId, openIds))
        : gt(zohoBills.balance, 0),
    )
    .limit(MAX_REREADS);

  let reread = 0;

  for (const { zohoBillId } of stale) {
    try {
      const bill = await getBill(zohoBillId);
      calls += 1;

      if (bill) {
        await upsertZohoBill(bill);
        reread += 1;
      }
    } catch (error) {
      calls += 1;
      /*
        Left as it is: an error here may be the daily limit or a blip, and
        clearing a balance on a guess would hide money we still owe.
      */
      logger.warn('Bill re-read failed; left unchanged', { zohoBillId, error: String(error) });
    }
  }

  return { skipped: false as const, open: open.size, reread, calls };
};

export default syncOpenBills;
