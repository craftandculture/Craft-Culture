import { TRPCError } from '@trpc/server';
import { eq } from 'drizzle-orm';

import dubaiToday from '@/app/_teamTasks/utils/dubaiToday';
import db from '@/database/client';
import { salesQuotes } from '@/database/schema';
import { adminProcedure } from '@/lib/trpc/procedures';

import { setSalesQuoteStatusSchema } from '../schemas/salesQuoteSchemas';
import publishProblems from '../utils/publishProblems';

/**
 * Publish, unpublish or archive a quote.
 *
 * Publishing is what makes /q/<slug> resolve, so it is kept separate from
 * saving — editing a live quote should not be able to expose it by accident,
 * and unpublishing must take it down immediately.
 *
 * Publishing is refused while any line on offer has no price, or while the
 * quote has no valid-until date (see publishProblems). A quote that is already
 * live is not re-checked, so quotes published before these rules keep working.
 *
 * `publishedAt` is stamped on first publish and preserved thereafter, so it
 * records when the client first had the link rather than the last edit.
 */
const adminSetSalesQuoteStatus = adminProcedure
  .input(setSalesQuoteStatusSchema)
  .mutation(async ({ input }) => {
    const { id, status } = input;

    const [existing] = await db
      .select({
        status: salesQuotes.status,
        publishedAt: salesQuotes.publishedAt,
        lines: salesQuotes.lines,
        validUntil: salesQuotes.validUntil,
      })
      .from(salesQuotes)
      .where(eq(salesQuotes.id, id))
      .limit(1);

    if (!existing) {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'Quote not found' });
    }

    if (status === 'published' && existing.status !== 'published') {
      const problems = publishProblems({
        lines: existing.lines ?? [],
        validUntil: existing.validUntil,
        today: dubaiToday(),
      });

      if (problems.length) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: problems.join(' ') });
      }
    }

    const [updated] = await db
      .update(salesQuotes)
      .set({
        status,
        publishedAt:
          status === 'published'
            ? (existing.publishedAt ?? new Date())
            : existing.publishedAt,
      })
      .where(eq(salesQuotes.id, id))
      .returning();

    if (!updated) {
      throw new TRPCError({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Failed to update quote status',
      });
    }

    return updated;
  });

export default adminSetSalesQuoteStatus;
