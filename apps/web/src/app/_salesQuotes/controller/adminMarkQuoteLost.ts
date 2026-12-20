import { TRPCError } from '@trpc/server';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import db from '@/database/client';
import { salesQuotes } from '@/database/schema';
import { adminProcedure } from '@/lib/trpc/procedures';

/**
 * Mark a quote lost, with why
 *
 * The quote is archived as well, which takes its link down: a lost offer
 * should not stay open for the client to accept later at old prices.
 * Publishing it again reopens it and clears the mark.
 *
 * Refused once the quote has a Zoho draft: that is an order, not a lost quote.
 *
 * @example
 *   await trpcClient.salesQuotes.admin.markLost.mutate({ id, reason: 'Bought elsewhere on price' });
 */
const adminMarkQuoteLost = adminProcedure
  .input(z.object({ id: z.string().uuid(), reason: z.string().trim().min(3).max(1000) }))
  .mutation(async ({ input, ctx }) => {
    const [quote] = await db
      .select({ options: salesQuotes.options })
      .from(salesQuotes)
      .where(eq(salesQuotes.id, input.id))
      .limit(1);

    if (!quote) throw new TRPCError({ code: 'NOT_FOUND', message: 'Quote not found' });

    if (quote.options?.zohoDraft) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'This quote already has a Zoho draft. Void the draft in Zoho first if the order is off.',
      });
    }

    const lost = {
      at: new Date().toISOString(),
      by: ctx.user.name ?? ctx.user.email ?? null,
      reason: input.reason,
    };

    const [updated] = await db
      .update(salesQuotes)
      .set({
        status: 'archived',
        options: sql`${salesQuotes.options} || ${JSON.stringify({ lost })}::jsonb`,
      })
      .where(eq(salesQuotes.id, input.id))
      .returning({ id: salesQuotes.id });

    return { id: updated?.id ?? input.id, lost };
  });

export default adminMarkQuoteLost;
