import { NextResponse } from 'next/server';

import pullOutletStock from '@/app/_distribution/data/pullOutletStock';
import isCronAuthorised from '@/lib/cron/isCronAuthorised';
import withCronLock from '@/lib/cron/withCronLock';
import logger from '@/utils/logger';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/**
 * City Drinks' stock position and PCO bundle SKUs, daily at 06:30 Dubai
 *
 * City Drinks regenerate their feed at 02:00 UTC; this reads it first.
 *
 * Refuses any call without `Authorization: Bearer <CRON_SECRET>`, and every
 * call when the secret is unset.
 */
export const GET = async (request: Request) => {
  if (!isCronAuthorised(request)) {
    return NextResponse.json({ error: 'Unauthorised' }, { status: 401 });
  }

  try {
    // One run at a time: an overlapping run would hold and sync the same lines
    const outcome = await withCronLock('outlet-stock', () => pullOutletStock());
    if (outcome.locked) return NextResponse.json({ skipped: 'locked' });

    return NextResponse.json(outcome.result);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error('outlet-stock cron failed', { error: message });
    return NextResponse.json({ error: message }, { status: 500 });
  }
};
