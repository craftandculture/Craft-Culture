import { and, eq } from 'drizzle-orm';

import db from '@/database/client';
import { teamTaskParts, teamTasks } from '@/database/schema';
import { teamProcedure } from '@/lib/trpc/procedures';

import dubaiToday from '../utils/dubaiToday';
import holdState from '../utils/holdState';

/**
 * The signed-in person's open parts, for the Tasks badge in the top bar
 *
 * Parts on jobs still waiting on someone are not counted: they cannot be
 * started yet. Overdue is judged on Dubai's date.
 *
 * @example
 *   const { open, overdue } = await trpcClient.teamTasks.myCount.query();
 */
const myCount = teamProcedure.query(async ({ ctx }) => {
  const rows = await db
    .select({ taskId: teamTasks.id, due: teamTaskParts.due, waitingOn: teamTasks.waitingOn, waitingUntil: teamTasks.waitingUntil })
    .from(teamTaskParts)
    .innerJoin(teamTasks, eq(teamTasks.id, teamTaskParts.taskId))
    .where(and(eq(teamTaskParts.ownerId, ctx.user.id), eq(teamTaskParts.done, false), eq(teamTasks.status, 'open')));

  const today = dubaiToday();
  const active = rows.filter((r) => holdState(r, today) !== 'hold');

  // By job, as the board shows them; a follow-up that has come is overdue
  const jobs = new Set(active.map((r) => r.taskId));
  const overdue = new Set(
    active.filter((r) => holdState(r, today) === 'followUp' || (r.due && r.due < today)).map((r) => r.taskId),
  );

  return { open: jobs.size, overdue: overdue.size };
});

export default myCount;
