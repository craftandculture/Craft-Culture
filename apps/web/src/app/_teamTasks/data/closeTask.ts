import { TRPCError } from '@trpc/server';
import { and, asc, eq } from 'drizzle-orm';

import db from '@/database/client';
import { teamTaskParts, teamTasks } from '@/database/schema';

import announceTask from './announceTask';
import logTaskEvent from './logTaskEvent';
import shiftDue from '../utils/shiftDue';

/**
 * Close a job whose parts are all done, and start the next one if it repeats
 *
 * Shared by the Close button and by ticking the last part, which closes the
 * job on its own (Laraine, 10 Dec 2026: finished jobs sat open until someone
 * pressed Close, six of them in her column alone).
 *
 * Refused while any part is open. The close only applies while the job is
 * still open, and the next job is created in the same transaction, so two
 * closes at once (two people, or a tick and a click) create one next job, and
 * a failed repeat leaves the job open.
 *
 * @example
 *   await closeTask(taskId, ctx.user, 'manual');
 *
 * @param taskId - The job
 * @param actor - Who closed it, or whose tick finished it
 * @param how - Pressed Close, or closed by its last tick
 * @returns The Slack result, the next job's id if it repeats, or null when the
 *   job was already closed by someone else
 */
const closeTask = async (
  taskId: string,
  actor: { id: string; name: string },
  how: 'manual' | 'auto',
) => {
  const [task] = await db.select().from(teamTasks).where(eq(teamTasks.id, taskId));

  if (!task || task.status !== 'open') {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'This job is not open.' });
  }

  const parts = await db
    .select()
    .from(teamTaskParts)
    .where(eq(teamTaskParts.taskId, task.id))
    .orderBy(asc(teamTaskParts.position));

  if (!parts.length || parts.some((p) => !p.done)) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Every part must be ticked off before the job can be closed.' });
  }

  const repeat = task.repeat === 'weekly' || task.repeat === 'monthly' ? task.repeat : null;

  const result = await db.transaction(async (tx) => {
    const [closed] = await tx
      .update(teamTasks)
      .set({ status: 'closed', closedAt: new Date(), closedBy: actor.id })
      .where(and(eq(teamTasks.id, task.id), eq(teamTasks.status, 'open')))
      .returning({ id: teamTasks.id });

    // Someone else closed or cancelled it between our read and this write
    if (!closed) return null;

    if (!repeat) return { nextTaskId: null as string | null };

    const [next] = await tx
      .insert(teamTasks)
      .values({
        title: task.title,
        areaId: task.areaId,
        forTag: task.forTag,
        urgent: task.urgent,
        repeat,
        linkUrl: task.linkUrl,
        linkLabel: task.linkLabel,
        partnerId: task.partnerId,
        createdBy: actor.id,
      })
      .returning({ id: teamTasks.id });
    const ids: string[] = [];
    for (const p of parts) {
      const [row] = await tx
        .insert(teamTaskParts)
        .values({ taskId: next!.id, ownerId: p.ownerId, what: p.what, due: p.due ? shiftDue(p.due, repeat) : null, position: p.position })
        .returning({ id: teamTaskParts.id });
      ids.push(row!.id);
    }
    for (const [i, p] of parts.entries()) {
      const waitsIdx = p.waitsForPartId ? parts.findIndex((q) => q.id === p.waitsForPartId) : -1;
      const id = ids.at(i);
      if (waitsIdx >= 0 && id) await tx.update(teamTaskParts).set({ waitsForPartId: ids.at(waitsIdx) ?? null }).where(eq(teamTaskParts.id, id));
    }
    return { nextTaskId: next!.id as string | null };
  });

  if (!result) return null;

  await logTaskEvent(
    task.id,
    actor.id,
    how === 'auto' ? `Closed automatically: ${actor.name} ticked the last part` : `${actor.name} closed the job`,
  );
  const slack = await announceTask(task.id, 'closed');

  if (result.nextTaskId && repeat) {
    await logTaskEvent(result.nextTaskId, actor.id, `Repeats ${repeat}: created when the previous one was closed`);
    await announceTask(result.nextTaskId, 'opened');
  }

  return { slack, nextTaskId: result.nextTaskId };
};

export default closeTask;
