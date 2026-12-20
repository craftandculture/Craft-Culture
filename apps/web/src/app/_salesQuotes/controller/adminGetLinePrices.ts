import { z } from 'zod';

import { adminProcedure } from '@/lib/trpc/procedures';

import getQuoteLinePrices from '../data/getQuoteLinePrices';

/**
 * Landed cost and today's In Bond for the lines in the builder
 *
 * Admin only: landed cost never leaves the staff screens.
 *
 * @example
 *   const prices = await trpcClient.salesQuotes.admin.linePrices.query({ lwin18s });
 */
const adminGetLinePrices = adminProcedure
  .input(z.object({ lwin18s: z.array(z.string()).max(1000) }))
  .query(async ({ input }) => getQuoteLinePrices(input.lwin18s));

export default adminGetLinePrices;
