import { TRPCError } from '@trpc/server';
import { and, eq, inArray } from 'drizzle-orm';

import db from '@/database/client';
import { quotes } from '@/database/schema';
import { approvedProcedure } from '@/lib/trpc/procedures';
import logger from '@/utils/logger';

import getQuoteByIdSchema from '../schemas/getQuoteByIdSchema';

/**
 * Delete a quote by ID
 *
 * @example
 *   await trpcClient.quotes.delete.mutate({ id: "uuid-here" });
 */
const quotesDelete = approvedProcedure
  .input(getQuoteByIdSchema)
  .mutation(async ({ input, ctx: { user } }) => {
    // Verify quote exists and belongs to user
    const existingQuote = await db
      .select()
      .from(quotes)
      .where(and(eq(quotes.id, input.id), eq(quotes.userId, user.id)))
      .limit(1);

    if (!existingQuote || existingQuote.length === 0) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Quote not found',
      });
    }

    /*
      Only quotes that never went anywhere can be deleted. Once a buy request,
      payment or PO is under way the quote is the commercial record of it.
    */
    const DELETABLE = ['draft', 'sent', 'rejected', 'expired'] as const;

    if (!DELETABLE.includes(existingQuote[0]!.status as (typeof DELETABLE)[number])) {
      throw new TRPCError({
        code: 'CONFLICT',
        message:
          'This quote is already with us as an order, so it cannot be deleted. Contact us if it needs cancelling.',
      });
    }

    try {
      await db
        .delete(quotes)
        .where(
          and(
            eq(quotes.id, input.id),
            eq(quotes.userId, user.id),
            inArray(quotes.status, [...DELETABLE]),
          ),
        );

      return { success: true };
    } catch (error) {
      logger.error('Error deleting quote', { error });
      throw new TRPCError({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Failed to delete quote',
      });
    }
  });

export default quotesDelete;
