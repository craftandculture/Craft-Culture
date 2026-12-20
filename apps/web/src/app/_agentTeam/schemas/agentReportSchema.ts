import { z } from 'zod';

import { TEAM_AGENT_IDS } from '../constants/agentTeam';

/**
 * A link a report item may carry: a page in the Index or a Gmail thread or
 * draft. Anything else is refused, so a report can never send someone to an
 * outside site.
 */
const safeLink = z
  .string()
  .trim()
  .max(500)
  .regex(/^(\/platform\/|https:\/\/mail\.google\.com\/)/, 'Links must point to the Index or Gmail');

export const agentReportItemSchema = z.object({
  title: z.string().trim().min(1).max(200),
  /** One or two lines of context */
  detail: z.string().trim().max(600).nullish(),
  /** The suggested answer or next step */
  suggestion: z.string().trim().max(400).nullish(),
  /** Who it went to or who should act: Kevin, Sophie, Laraine … */
  owner: z.string().trim().max(60).nullish(),
  link: safeLink.nullish(),
});

export type AgentReportItem = z.infer<typeof agentReportItemSchema>;

/**
 * One run's report, posted by an agent to `/api/v1/agent/outputs`
 *
 * `needsYou` are Kevin's calls; `drafts` are what is ready for a person to
 * send; `handled` is what the agent routed or filed. In shadow mode the agent
 * only says what it would have drafted or routed.
 */
const agentReportSchema = z.object({
  agentId: z.enum(TEAM_AGENT_IDS),
  title: z.string().trim().min(1).max(200),
  /** The full brief as posted to Slack, kept for the record */
  content: z.string().max(20000),
  shadow: z.boolean().default(true),
  needsYou: z.array(agentReportItemSchema).max(15).default([]),
  drafts: z.array(agentReportItemSchema).max(60).default([]),
  handled: z.array(agentReportItemSchema).max(100).default([]),
});

export type AgentReportInput = z.infer<typeof agentReportSchema>;

export default agentReportSchema;
