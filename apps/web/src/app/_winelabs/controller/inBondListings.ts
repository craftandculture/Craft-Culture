import { TRPCError } from '@trpc/server';
import { z } from 'zod';

import isInternalLwin from '@/app/_winelabs/utils/isInternalLwin';
import lwin11Of from '@/app/_winelabs/utils/lwin11Of';
import { teamProcedure } from '@/lib/trpc/procedures';
import assertWinelabsBudget from '@/lib/winelabs/assertWinelabsBudget';
import endpointCredits from '@/lib/winelabs/endpointCredits';
import readableWinelabsError from '@/lib/winelabs/readableWinelabsError';
import winelabsFetch from '@/lib/winelabs/winelabsFetch';
import logger from '@/utils/logger';

const MAX_WINES = 12;

type Row = Record<string, unknown>;

/**
 * Merchants' in-bond offers for a wine across Europe, with the shop's country
 *
 * The exchanges Wine Labs reads are London only, so a European in-bond price
 * comes from merchant offers marked IB instead (Kevin, 15 Dec 2026: price a
 * list against London and Europe in bond). Returns each IB offer's country,
 * shop, format and USD bottle price, compact; nothing is saved.
 *
 * @example
 *   await trpcClient.wms.admin.stock.pricing.inBondListings.mutate({ lwin18s: ['1011872-2020-06-00750'] });
 */
const inBondListings = teamProcedure
  .input(z.object({ lwin18s: z.array(z.string().min(1)).min(1).max(MAX_WINES) }))
  .mutation(async ({ input }) => {
    // One listings call a wine, counted before any is asked
    try {
      await assertWinelabsBudget(input.lwin18s.length * endpointCredits.listings);
    } catch (error) {
      throw new TRPCError({ code: 'PRECONDITION_FAILED', message: readableWinelabsError(error) });
    }

    return Promise.all(
      input.lwin18s.map(async (lwin18) => {
        const code = lwin11Of(lwin18);
        if (!code || isInternalLwin(code.lwin7)) return { lwin18, error: 'No LWIN', offers: [] };
        try {
          const body = await winelabsFetch('listings', {
            lwin: code.lwin7,
            vintage: code.vintage,
            continents: ['Europe'],
            currency: 'USD',
            limit: 100,
          });
          const results = body && typeof body === 'object' ? (body as Row).results : null;
          const rows = Array.isArray(results) ? (results as Row[]) : [];
          const offers = rows
            .filter((row) => String(row.offer_type ?? '').toUpperCase() === 'IB')
            .map((row) => ({
              country: String(row.shop_country_code ?? ''),
              shop: String(row.shop_name ?? ''),
              format: String(row.offer_format ?? ''),
              volume: Number(row.offer_volume ?? 0) || null,
              priceUsd: Number(row.offer_adjusted_price ?? 0) || null,
              title: String(row.offer_title ?? '').slice(0, 80),
            }));
          return { lwin18, error: null, total: rows.length, offers };
        } catch (error) {
          logger.error('Wine Labs listings failed', { lwin18, error: error instanceof Error ? error.message : String(error) });
          return { lwin18, error: readableWinelabsError(error), offers: [] };
        }
      }),
    );
  });

export default inBondListings;
