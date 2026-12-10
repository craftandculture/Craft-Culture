import { TRPCError } from '@trpc/server';
import { z } from 'zod';

import { teamProcedure } from '@/lib/trpc/procedures';

import closeTask from '../data/closeTask';

/**
 * Close a job by hand once every part is done
 *
 * Ticking the last part closes a job on its own; this is for jobs finished
 * before that, and for closing from the weekly review. See `closeTask`.
 *
 * @example
 *   await trpcClient.teamTasks.closeJob.mutate({ taskId });
 */
const closeJob = teamProcedure.input(z.object({ taskId: z.string().uuid() })).mutation(async ({ input, ctx }) => {
  const result = await closeTask(input.taskId, ctx.user, 'manual');

  if (!result) {
    throw new TRPCError({ code: 'CONFLICT', message: 'This job has just been closed by someone else.' });
  }

  return result;
});

export default closeJob;
