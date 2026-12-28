import { NextResponse } from 'next/server';

import runStockCheck from '@/app/_stockCheck/data/runStockCheck';
import isCronAuthorised from '@/lib/cron/isCronAuthorised';
import logger from '@/utils/logger';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/**
 * The nightly stock checker, on Vercel's schedule (22:00 UTC, 02:00 Dubai)
 *
 * Scans Stock Explorer, applies the safe fixes (or records them as "would
 * fix" in shadow mode), queues the rest for review and posts the summary to
 * #agent-stock. Refuses any call without `Authorization: Bearer
 * <CRON_SECRET>`, and every call when the secret is unset.
 */
export const GET = async (request: Request) => {
  if (!isCronAuthorised(request)) {
    return NextResponse.json({ error: 'Unauthorised' }, { status: 401 });
  }

  try {
    const result = await runStockCheck({ postToSlack: true });

    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    logger.error('Stock check failed', { error: message });

    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
};
