import { and, desc, eq } from 'drizzle-orm';

import db from '@/database/client';
import { agentOutputs } from '@/database/schema';
import { teamProcedure } from '@/lib/trpc/procedures';

import { TEAM_AGENTS, TEAM_AGENT_IDS } from '../constants/agentTeam';
import type { AgentReportItem } from '../schemas/agentReportSchema';
import describeReportAge from '../utils/describeReportAge';

interface ReportData {
  shadow?: boolean;
  needsYou?: AgentReportItem[];
  drafts?: AgentReportItem[];
  handled?: AgentReportItem[];
}

/**
 * The latest report from each agent on the team, for the Home card
 *
 * Every agent is listed even before its first report, so the card can say it
 * has not reported yet. Each carries its age and whether it is stale.
 *
 * @example
 *   const reports = await trpcClient.agentTeam.getReports.query();
 */
const getAgentTeamReports = teamProcedure.query(async () => {
  const now = new Date();

  return Promise.all(
    TEAM_AGENT_IDS.map(async (agentId) => {
      const [latest] = await db
        .select({
          title: agentOutputs.title,
          data: agentOutputs.data,
          createdAt: agentOutputs.createdAt,
        })
        .from(agentOutputs)
        .where(and(eq(agentOutputs.agentId, agentId), eq(agentOutputs.type, 'report')))
        .orderBy(desc(agentOutputs.createdAt))
        .limit(1);

      if (!latest) return { agentId, label: TEAM_AGENTS[agentId], report: null };

      const data = (latest.data ?? {}) as ReportData;

      return {
        agentId,
        label: TEAM_AGENTS[agentId],
        report: {
          title: latest.title,
          reportedAt: latest.createdAt.toISOString(),
          ...describeReportAge(latest.createdAt, now),
          shadow: data.shadow ?? true,
          needsYou: data.needsYou ?? [],
          drafts: data.drafts ?? [],
          handled: data.handled ?? [],
        },
      };
    }),
  );
});

export default getAgentTeamReports;
