import announceTask from '@/app/_teamTasks/data/announceTask';
import getTeam from '@/app/_teamTasks/data/getTeam';
import logTaskEvent from '@/app/_teamTasks/data/logTaskEvent';
import resolveArea from '@/app/_teamTasks/data/resolveArea';
import writeParts from '@/app/_teamTasks/data/writeParts';
import PartnerApiBadRequest from '@/app/api/v1/_utils/PartnerApiBadRequest';
import db from '@/database/client';
import { teamTasks } from '@/database/schema';

import { AGENT_TASK_AREA } from '../constants/agentTeam';
import type { AgentTaskInput } from '../schemas/agentTaskSchema';

/**
 * Add a Team Task for one person on the team, on an agent's behalf
 *
 * The owner is matched by first name against the C&C team only (never a
 * partner's people). No match, or more than one, refuses the task with the
 * names that would work, so a job is never filed against the wrong person.
 * The job goes under "From agents" and is announced in #tasks like any other.
 *
 * @example
 *   await createAgentTask({ title: 'Chase Client A', owner: 'Laraine', what: 'Send the second reminder', urgent: false });
 *
 * @param input - The validated task
 * @returns The new job's id and whether #tasks was told
 */
const createAgentTask = async (input: AgentTaskInput) => {
  const team = await getTeam();
  const wanted = input.owner.trim().toLowerCase();
  const matches = team.filter((member) => {
    const name = (member.name ?? '').trim().toLowerCase();
    return name === wanted || name.split(/\s+/)[0] === wanted;
  });

  if (matches.length !== 1) {
    const names = team.map((member) => member.name).filter(Boolean).join(', ');
    throw new PartnerApiBadRequest(
      matches.length === 0
        ? `No one on the team is called "${input.owner}". Use one of: ${names}`
        : `"${input.owner}" matches more than one person. Use a full name: ${names}`,
    );
  }

  const owner = matches[0]!;

  const taskId = await db.transaction(async (tx) => {
    const areaId = await resolveArea(tx, null, AGENT_TASK_AREA);
    const [task] = await tx
      .insert(teamTasks)
      .values({
        title: input.title,
        areaId,
        urgent: input.urgent,
        linkUrl: input.link ?? null,
        linkLabel: input.link ? input.title : null,
      })
      .returning({ id: teamTasks.id });

    await writeParts(tx, task!.id, [{ ownerId: owner.id, what: input.what, due: input.due ?? null, waitsForIndex: null }]);

    return task!.id;
  });

  await logTaskEvent(taskId, null, 'An agent added the job');
  const slack = await announceTask(taskId, 'opened');

  return { taskId, owner: owner.name, slack };
};

export default createAgentTask;
