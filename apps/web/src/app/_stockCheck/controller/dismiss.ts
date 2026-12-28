import { TRPCError } from '@trpc/server';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

import db from '@/database/client';
import { stockCheckFindings } from '@/database/schema';
import { staffAdminProcedure } from '@/lib/trpc/procedures';

import stockCheckTablesReady from '../data/stockCheckTablesReady';

/**
 * Dismiss a finding with a short reason
 *
 * It stays quiet until the row it is about changes (its fingerprint), then
 * reopens if the problem is still there. Also used after a fix made from the
 * card, with the fix as the reason, so the card leaves the queue at once.
 *
 * @example
 *   await trpcClient.stockCheck.dismiss.mutate({ id, reason: 'Recorded right: checked the case' });
 */
const dismiss = staffAdminProcedure
  .input(z.object({ id: z.string().uuid(), reason: z.string().trim().min(3).max(300) }))
  .mutation(async ({ input, ctx }) => {
    if (!(await stockCheckTablesReady())) {
      throw new TRPCError({ code: 'PRECONDITION_FAILED', message: 'The stock checker is not set up yet' });
    }

    const [row] = await db
      .update(stockCheckFindings)
      .set({
        status: 'dismissed',
        reason: input.reason,
        dismissedBy: ctx.user.id,
        dismissedAt: new Date(),
      })
      .where(and(eq(stockCheckFindings.id, input.id), eq(stockCheckFindings.status, 'open')))
      .returning({ id: stockCheckFindings.id });

    if (!row) throw new TRPCError({ code: 'NOT_FOUND', message: 'That finding is no longer open' });

    return row;
  });

export default dismiss;
