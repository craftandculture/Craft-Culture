import { z } from 'zod';

import isInternalLwin from '@/app/_winelabs/utils/isInternalLwin';
import lwin11Of from '@/app/_winelabs/utils/lwin11Of';
import { teamProcedure } from '@/lib/trpc/procedures';
import winelabsFetch from '@/lib/winelabs/winelabsFetch';

/** Wines a call takes: two exchange questions each, 30 credits */
const MAX_WINES = 12;

type Row = Record<string, unknown>;

const rowsOf = (body: unknown) => {
  const results = body && typeof body === 'object' ? (body as Row).results : null;
  return Array.isArray(results) ? results.filter((row): row is Row => Boolean(row) && typeof row === 'object') : [];
};

const num = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Where an order or trade sits, as far as the row says */
const countryOf = (row: Row) =>
  String(row.country_code ?? row.country ?? row.location_country ?? row.location ?? row.warehouse_country ?? '') ||
  null;

/**
 * A wine's in-bond market split by venue and country, not merged into one
 *
 * The London column merges every exchange into one bid, ask and last trade.
 * Pricing a list against "London and Europe in bond" (Kevin, 15 Dec 2026)
 * needs to see which venue and country each price comes from. Asks the
 * order book and trades in bond, every venue, and returns the best bid, best
 * ask and last trade for each venue and country. About 30 credits a wine;
 * nothing is saved.
 *
 * @example
 *   await trpcClient.wms.admin.stock.pricing.inBondByVenue.mutate({ lwin18s: ['1082542-2009-01-01500'] });
 */
const inBondByVenue = teamProcedure
  .input(z.object({ lwin18s: z.array(z.string().min(1)).min(1).max(MAX_WINES) }))
  .mutation(async ({ input }) =>
    Promise.all(
      input.lwin18s.map(async (lwin18) => {
        const code = lwin11Of(lwin18);
        if (!code || isInternalLwin(code.lwin7)) return { lwin18, error: 'No LWIN the exchanges know', venues: [] };

        try {
          const query = { lwin: code.lwin7, vintage: code.vintage, duty_code: 'IB', currency: 'USD', format: code.format };
          const [orderbook, trades] = await Promise.all([
            winelabsFetch('exchange/orderbook', { ...query, limit: 100 }),
            winelabsFetch('exchange/trades', { ...query, limit: 50, sort_by: 'traded_at', sort_direction: 'desc' }),
          ]);

          const ours = (row: Row) =>
            String(row.vintage ?? '') === code.vintage &&
            Number(row.format ?? 750) === Number(code.format) &&
            String(row.duty_code ?? 'IB') === 'IB' &&
            num(row.adjusted_price) !== null;

          const venues = new Map<
            string,
            { source: string; country: string | null; bidUsd: number | null; askUsd: number | null; lastUsd: number | null; lastTradedAt: string | null; orders: number }
          >();
          const entry = (row: Row) => {
            const source = String(row.source ?? 'unknown');
            const country = countryOf(row);
            const key = `${source}|${country ?? ''}`;
            const found = venues.get(key) ?? { source, country, bidUsd: null, askUsd: null, lastUsd: null, lastTradedAt: null, orders: 0 };
            venues.set(key, found);
            return found;
          };

          for (const row of rowsOf(orderbook).filter(ours)) {
            const venue = entry(row);
            const price = num(row.adjusted_price)!;
            venue.orders += 1;
            if (row.bid_ask === 'BID') venue.bidUsd = Math.max(venue.bidUsd ?? 0, price);
            if (row.bid_ask === 'ASK') venue.askUsd = Math.min(venue.askUsd ?? Infinity, price);
          }
          for (const row of rowsOf(trades).filter(ours)) {
            const venue = entry(row);
            const at = String(row.traded_at ?? '');
            if (!venue.lastTradedAt || at > venue.lastTradedAt) {
              venue.lastTradedAt = at || null;
              venue.lastUsd = num(row.adjusted_price);
            }
          }

          // The fields a row carries, so a venue's location can be read even if named differently
          const sample = rowsOf(orderbook)[0] ?? rowsOf(trades)[0];
          return { lwin18, error: null, venues: [...venues.values()], fields: sample ? Object.keys(sample) : [] };
        } catch (error) {
          return { lwin18, error: error instanceof Error ? error.message : 'Wine Labs did not answer', venues: [] };
        }
      }),
    ),
  );

export default inBondByVenue;
