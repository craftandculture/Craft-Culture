import { AGENT_DRAFT_PERMISSION } from '@/app/_agentTeam/constants/agentTeam';
import saveAgentReport from '@/app/_agentTeam/data/saveAgentReport';
import agentReportSchema from '@/app/_agentTeam/schemas/agentReportSchema';
import withAgentKey from '@/app/_agentTeam/utils/withAgentKey';
import PartnerApiBadRequest from '@/app/api/v1/_utils/PartnerApiBadRequest';

export const dynamic = 'force-dynamic';

/**
 * POST /api/v1/agent/outputs
 *
 * An agent's report for one run: Needs you, Drafts waiting, Handled. Shown on
 * the Home card. Agent keys only (`agent:draft`).
 *
 * @example
 *   POST /api/v1/agent/outputs
 *   { "agentId": "finance", "title": "Chase list", "content": "…", "drafts": [{ "title": "Client A, INV-0412" }] }
 */
export const POST = withAgentKey('/api/v1/agent/outputs', AGENT_DRAFT_PERMISSION, async ({ request }) => {
  const body = await request.json().catch(() => {
    throw new PartnerApiBadRequest('Body must be JSON');
  });
  const parsed = agentReportSchema.safeParse(body);

  if (!parsed.success) {
    throw new PartnerApiBadRequest(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  }

  return saveAgentReport(parsed.data);
});
