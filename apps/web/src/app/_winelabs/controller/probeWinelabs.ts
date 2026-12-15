import { z } from 'zod';

import { adminProcedure } from '@/lib/trpc/procedures';
import winelabsFetch from '@/lib/winelabs/winelabsFetch';

/**
 * Ask a Wine Labs market endpoint with any filters, and see the raw answer
 *
 * Wine Labs documents its filters (region, countries, pricing style) without
 * their values, so finding which return European in-bond prices means trying
 * them. One call at a time, admin only, counted against the month's cap like
 * every other call. The answer is trimmed, not saved.
 *
 * @example
 *   await trpcClient.wms.admin.stock.pricing.probeWinelabs.mutate({
 *     endpoint: 'listings', body: { lwin: '1011872', vintage: '2020', countries: ['FR'] },
 *   });
 */
const probeWinelabs = adminProcedure
  .input(
    z.object({
      endpoint: z.enum(['exchange/orderbook', 'exchange/trades', 'listings', 'price_stats']),
      body: z.record(z.string(), z.unknown()),
    }),
  )
  .mutation(async ({ input }) => {
    const answer = await winelabsFetch(input.endpoint, input.body);
    return JSON.stringify(answer).slice(0, 20_000);
  });

export default probeWinelabs;
