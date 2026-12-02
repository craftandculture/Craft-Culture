import { NextResponse } from 'next/server';

import syncOpenBills from '@/app/_payments/data/syncOpenBills';
import isCronAuthorised from '@/lib/cron/isCronAuthorised';
import logger from '@/utils/logger';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/**
 * Open supplier bills from Zoho, every two hours, for Finance › Payments
 *
 * Reads only open, overdue and part-paid bills (a few Zoho calls a run).
 * Refuses any call without `Authorization: Bearer <CRON_SECRET>`.
 */
export const GET = async (request: Request) => {
  if (!isCronAuthorised(request)) {
    return NextResponse.json({ error: 'Unauthorised' }, { status: 401 });
  }

  try {
    return NextResponse.json(await syncOpenBills());
  } catch (error) {
    logger.error('Open bills sync failed', { error: String(error) });
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
};
