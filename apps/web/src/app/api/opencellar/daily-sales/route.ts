import { NextResponse } from 'next/server';

import getOpenCellarDailySales from '@/app/_distribution/data/getOpenCellarDailySales';
import logger from '@/utils/logger';
import matchesSecret from '@/utils/matchesSecret';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Open Cellar's daily sales at City Drinks, for the Open Cellar dashboard
 *
 * Read server to server by craftculture.xyz/api/oc-sales, which sits behind the
 * dashboard's own password. Sends `Authorization: Bearer
 * <OPENCELLAR_FEED_TOKEN>`; anything else is refused, and so is every call when
 * the token is not set.
 *
 * `?days=` sets how many daily counts to read, 1–120 (default 90).
 */
export const GET = async (request: Request) => {
  const header = request.headers.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';

  if (!matchesSecret(token, process.env.OPENCELLAR_FEED_TOKEN)) {
    return NextResponse.json({ error: 'Unauthorised' }, { status: 401 });
  }

  const asked = Number(new URL(request.url).searchParams.get('days') ?? 90);
  const days = Number.isFinite(asked) ? Math.min(120, Math.max(1, Math.round(asked))) : 90;

  try {
    const sales = await getOpenCellarDailySales(days);

    if (!sales) {
      return NextResponse.json({ error: 'City Drinks outlet not found' }, { status: 404 });
    }

    return NextResponse.json(sales);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    logger.error('Open Cellar daily sales failed', { error: message });

    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
};
