import { TRPCError } from '@trpc/server';
import { eq, sql } from 'drizzle-orm';

import dubaiToday from '@/app/_teamTasks/utils/dubaiToday';
import db from '@/database/client';
import { salesQuotes } from '@/database/schema';
import type { SalesQuoteOptions } from '@/database/schema';
import { adminProcedure } from '@/lib/trpc/procedures';

import { BELOW_COST_PREFIX } from '../constants';
import getQuoteLinePrices from '../data/getQuoteLinePrices';
import { setSalesQuoteStatusSchema } from '../schemas/salesQuoteSchemas';
import checkQuoteLine from '../utils/checkQuoteLine';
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
  .mutation(async ({ input, ctx }) => {
    const { id, status, belowCostReason } = input;

    const [existing] = await db
      .select({
        status: salesQuotes.status,
        publishedAt: salesQuotes.publishedAt,
        lines: salesQuotes.lines,
        validUntil: salesQuotes.validUntil,
        options: salesQuotes.options,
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

    const opening = status === 'published' && existing.status !== 'published';
    // only the keys this changes; merged in SQL so a client view or
    // acceptance landing at the same moment is kept
    const patch: SalesQuoteOptions = {};

    /*
      A line at or under what the bottle cost us goes out only with a reason
      someone typed: a clearance, a client relationship, a matched price.
      Checked here, not only in the builder, so no path publishes one silently.
    */
    if (opening) {
      const offered = (existing.lines ?? []).filter((line) => !line.oos && line.lwin18);
      const prices = await getQuoteLinePrices(offered.map((line) => line.lwin18));
      const below = offered.flatMap((line) => {
        const check = checkQuoteLine(line.busd, prices[line.lwin18]?.landed, null);
        return check.belowCost && check.landed != null
          ? [{ lwin18: line.lwin18, wine: `${line.wine}${line.vintage ? ` ${line.vintage}` : ''}`, busd: line.busd, landed: check.landed }]
          : [];
      });

      if (below.length && !belowCostReason) {
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message:
            `${BELOW_COST_PREFIX} ${below
              .slice(0, 5)
              .map((line) => `${line.wine} at $${line.busd.toFixed(2)} (landed $${line.landed.toFixed(2)})`)
              .join('; ')}${below.length > 5 ? ` and ${below.length - 5} more` : ''}. ` +
            'Give a reason to publish it as it is.',
        });
      }

      if (below.length && belowCostReason) {
        patch.belowCost = {
          reason: belowCostReason,
          at: new Date().toISOString(),
          by: ctx.user.name ?? ctx.user.email ?? null,
          lines: below,
        };
      }

      // when the link first went out
      patch.sentAt = existing.options?.sentAt ?? new Date().toISOString();
    }

    const [updated] = await db
      .update(salesQuotes)
      .set({
        status,
        // publishing again reopens a quote marked lost
        ...(opening && {
          options: sql`(${salesQuotes.options} - 'lost') || ${JSON.stringify(patch)}::jsonb`,
        }),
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
