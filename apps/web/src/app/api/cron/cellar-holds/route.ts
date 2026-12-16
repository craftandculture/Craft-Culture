import { NextResponse } from 'next/server';

import expireCellarReservations from '@/app/_cellar/data/expireCellarReservations';
import isCronAuthorised from '@/lib/cron/isCronAuthorised';
import withCronLock from '@/lib/cron/withCronLock';
import logger from '@/utils/logger';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/**
 * Release Private Cellar holds past their expiry, hourly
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
    const outcome = await withCronLock('cellar-holds', () => expireCellarReservations());
    if (outcome.locked) return NextResponse.json({ skipped: 'locked' });

    return NextResponse.json(outcome.result);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error('cellar-holds cron failed', { error: message });
    return NextResponse.json({ error: message }, { status: 500 });
  }
};
