import { TRPCError } from '@trpc/server';
import { inArray } from 'drizzle-orm';
import { z } from 'zod';

import fetchInBondByVenue from '@/app/_winelabs/data/fetchInBondByVenue';
import type { InBondVenue } from '@/app/_winelabs/data/fetchInBondByVenue';
import isInternalLwin from '@/app/_winelabs/utils/isInternalLwin';
import lwin11Of from '@/app/_winelabs/utils/lwin11Of';
import db from '@/database/client';
import { winelabsVenueCache } from '@/database/schema';
import { teamProcedure } from '@/lib/trpc/procedures';
import assertWinelabsBudget from '@/lib/winelabs/assertWinelabsBudget';
import endpointCredits from '@/lib/winelabs/endpointCredits';
import readableWinelabsError from '@/lib/winelabs/readableWinelabsError';
import WinelabsCapError from '@/lib/winelabs/WinelabsCapError';
import logger from '@/utils/logger';
import tryCatch from '@/utils/tryCatch';

/** Wines a call takes: two exchange questions each, 30 credits */
const MAX_WINES = 12;

/** A cached answer younger than this is served without asking Wine Labs */
const CACHE_DAYS = 7;

/** Credits one wine costs when asked live */
const CREDITS_PER_WINE = endpointCredits['exchange/orderbook'] + endpointCredits['exchange/trades'];

interface CachedVenues {
  venues: InBondVenue[];
  fields: string[];
}

const keyOf = (lwin11: string, format: string) => `${lwin11}:${format}`;

/**
 * A wine's in-bond market split by venue and country, not merged into one
 *
 * The London column merges every exchange into one bid, ask and last trade.
 * Pricing a list against "London and Europe in bond" (Kevin, 15 Dec 2026)
 * needs to see which venue and country each price comes from. Asks the
 * order book and trades in bond, every venue, and returns the best bid, best
 * ask and last trade for each venue and country.
 *
 * About 30 credits a wine, so each answer is kept for 7 days per wine,
 * vintage and bottle size and served from the cache; `refresh` asks again.
 * The wines still to be asked are counted against the month's cap before any
 * call is made, so a click cannot overshoot it. Without the cache table (a
 * migration that did not run) every wine is simply asked live.
 *
 * @example
 *   await trpcClient.wms.admin.stock.pricing.inBondByVenue.mutate({ lwin18s: ['1082542-2009-01-01500'] });
 *   await trpcClient.wms.admin.stock.pricing.inBondByVenue.mutate({ lwin18s: [...], refresh: true });
 */
const inBondByVenue = teamProcedure
  .input(
    z.object({
      lwin18s: z.array(z.string().min(1)).min(1).max(MAX_WINES),
      /** Ask Wine Labs again even when a cached answer is fresh */
      refresh: z.boolean().optional(),
    }),
  )
  .mutation(async ({ input }) => {
    const wines = input.lwin18s.map((lwin18) => ({ lwin18, code: lwin11Of(lwin18) }));
    const priceable = wines.filter(
      (wine): wine is { lwin18: string; code: NonNullable<typeof wine.code> } =>
        Boolean(wine.code) && !isInternalLwin(wine.code!.lwin7),
    );

    const cached = new Map<string, { result: CachedVenues; fetchedAt: Date }>();
    if (!input.refresh && priceable.length) {
      const [rows, cacheError] = await tryCatch(() =>
        db
          .select()
          .from(winelabsVenueCache)
          .where(inArray(winelabsVenueCache.lwin11, [...new Set(priceable.map(({ code }) => code.lwin11))])),
      );
      if (cacheError) logger.warn('Wine Labs venue cache unreadable; asking live', { error: cacheError });
      const freshAfter = Date.now() - CACHE_DAYS * 24 * 60 * 60 * 1000;
      for (const row of rows ?? []) {
        if (row.fetchedAt.getTime() >= freshAfter) {
          cached.set(keyOf(row.lwin11, row.format), {
            result: row.result as unknown as CachedVenues,
            fetchedAt: row.fetchedAt,
          });
        }
      }
    }

    // Distinct wines still to ask: the same wine twice in a request is asked once
    const toAsk = new Map(
      priceable
        .filter(({ code }) => !cached.has(keyOf(code.lwin11, code.format)))
        .map(({ code }) => [keyOf(code.lwin11, code.format), code]),
    );

    try {
      await assertWinelabsBudget(toAsk.size * CREDITS_PER_WINE);
    } catch (error) {
      if (error instanceof WinelabsCapError) {
        throw new TRPCError({ code: 'PRECONDITION_FAILED', message: error.message });
      }
      throw error;
    }

    const live = new Map<string, { result: CachedVenues | null; error: string | null }>(
      await Promise.all(
        [...toAsk].map(async ([key, code]): Promise<[string, { result: CachedVenues | null; error: string | null }]> => {
          try {
            const result = await fetchInBondByVenue(code);
            const fetchedAt = new Date();
            const [, writeError] = await tryCatch(() =>
              db
                .insert(winelabsVenueCache)
                .values({ lwin11: code.lwin11, format: code.format, result: result as unknown as Record<string, unknown>, fetchedAt })
                .onConflictDoUpdate({
                  target: [winelabsVenueCache.lwin11, winelabsVenueCache.format],
                  set: { result: result as unknown as Record<string, unknown>, fetchedAt },
                }),
            );
            if (writeError) logger.warn('Could not cache Wine Labs venues', { lwin11: code.lwin11, error: writeError });
            return [key, { result, error: null }];
          } catch (error) {
            logger.error('Wine Labs by-venue lookup failed', {
              lwin11: code.lwin11,
              format: code.format,
              error: error instanceof Error ? error.message : String(error),
            });
            return [key, { result: null, error: readableWinelabsError(error) }];
          }
        }),
      ),
    );

    return wines.map(({ lwin18, code }) => {
      if (!code || isInternalLwin(code.lwin7)) {
        return { lwin18, error: 'No LWIN the exchanges know', venues: [] as InBondVenue[], fields: [] as string[], cachedAt: null };
      }
      const key = keyOf(code.lwin11, code.format);
      const hit = cached.get(key);
      if (hit) {
        return { lwin18, error: null, venues: hit.result.venues ?? [], fields: hit.result.fields ?? [], cachedAt: hit.fetchedAt };
      }
      const asked = live.get(key);
      if (!asked?.result) {
        return { lwin18, error: asked?.error ?? 'Wine Labs did not answer', venues: [] as InBondVenue[], fields: [] as string[], cachedAt: null };
      }
      return { lwin18, error: null, venues: asked.result.venues, fields: asked.result.fields, cachedAt: null };
    });
  });

export default inBondByVenue;
