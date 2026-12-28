import { TRPCError } from '@trpc/server';
import { z } from 'zod';

import { staffAdminProcedure } from '@/lib/trpc/procedures';

import stockCheckTablesReady from '../data/stockCheckTablesReady';
import undoStockCheckFix from '../data/undoStockCheckFix';

/**
 * Undo one automatic fix: the value goes back only if nobody has changed it
 * since
 *
 * @example
 *   await trpcClient.stockCheck.undoFix.mutate({ id });
 */
const undoFix = staffAdminProcedure
  .input(z.object({ id: z.string().uuid() }))
  .mutation(async ({ input, ctx }) => {
    if (!(await stockCheckTablesReady())) {
      throw new TRPCError({ code: 'PRECONDITION_FAILED', message: 'The stock checker is not set up yet' });
    }

    return undoStockCheckFix(input.id, ctx.user.id);
  });

export default undoFix;
