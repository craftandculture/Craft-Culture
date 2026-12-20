import db from '@/database/client';
import { agentOutputs, agentRuns } from '@/database/schema';

import type { AgentReportInput } from '../schemas/agentReportSchema';

/**
 * Store one agent run's report, for the Home card and the record
 *
 * Uses the same two tables as the Intelligence agents (a run, then its
 * output), so no new table is needed. The run is recorded as completed at
 * once: the work happened in the agent's own routine, not here.
 *
 * @example
 *   const { runId } = await saveAgentReport(report);
 *
 * @param report - The validated report
 * @returns The ids of the run and output written
 */
const saveAgentReport = async (report: AgentReportInput) => {
  const now = new Date();

  return db.transaction(async (tx) => {
    const [run] = await tx
      .insert(agentRuns)
      .values({
        agentId: report.agentId,
        status: 'completed',
        startedAt: now,
        completedAt: now,
        metadata: { source: 'claude-routine', shadow: report.shadow },
      })
      .returning({ id: agentRuns.id });

    const [output] = await tx
      .insert(agentOutputs)
      .values({
        agentId: report.agentId,
        runId: run!.id,
        type: 'report',
        title: report.title,
        content: report.content,
        data: {
          shadow: report.shadow,
          needsYou: report.needsYou,
          drafts: report.drafts,
          handled: report.handled,
        },
      })
      .returning({ id: agentOutputs.id });

    return { runId: run!.id, outputId: output!.id };
  });
};

export default saveAgentReport;
