import { AGENT_DRAFT_PERMISSION } from '@/app/_agentTeam/constants/agentTeam';
import createAgentTask from '@/app/_agentTeam/data/createAgentTask';
import agentTaskSchema from '@/app/_agentTeam/schemas/agentTaskSchema';
import withAgentKey from '@/app/_agentTeam/utils/withAgentKey';
import PartnerApiBadRequest from '@/app/api/v1/_utils/PartnerApiBadRequest';

export const dynamic = 'force-dynamic';

/**
 * POST /api/v1/agent/tasks
 *
 * Hand a job to one person on the team; it is filed under "From agents" and
 * announced in #tasks. Agent keys only (`agent:draft`).
 *
 * @example
 *   POST /api/v1/agent/tasks
 *   { "title": "Chase Client A", "owner": "Laraine", "what": "Send the second reminder", "due": "2026-12-22" }
 */
export const POST = withAgentKey('/api/v1/agent/tasks', AGENT_DRAFT_PERMISSION, async ({ request }) => {
  const body = await request.json().catch(() => {
    throw new PartnerApiBadRequest('Body must be JSON');
  });
  const parsed = agentTaskSchema.safeParse(body);

  if (!parsed.success) {
    throw new PartnerApiBadRequest(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  }

  return createAgentTask(parsed.data);
});
