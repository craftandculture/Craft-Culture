/**
 * The agent team: the Claude routines that read the business and hand drafts
 * to a named person (plan hazy-wibbling-frost, 20 Dec 2026)
 *
 * They are not the Monday "Intelligence" agents in `_agents/`, which ran on
 * hand-uploaded lists and were replaced by these. These run outside the Index
 * as scheduled Claude routines and reach it only through `/api/v1/agent/*`,
 * with a key that carries the two permissions below.
 */

/** Read the brief inputs: payments, low stock, tasks waiting on Kevin, freight */
export const AGENT_READ_PERMISSION = 'agent:read';

/** Store a report for the Home card, and add a Team Task */
export const AGENT_DRAFT_PERMISSION = 'agent:draft';

/**
 * What an agent key carries. `read:inventory` without `feed:partner` is the
 * full catalogue, both price tiers, so "price for X?" replies come from the
 * live price list and never from a guess. Only C&C's own partner record can
 * hold such a key; partner screens cannot grant any of these.
 */
export const AGENT_KEY_PERMISSIONS = [AGENT_READ_PERMISSION, AGENT_DRAFT_PERMISSION, 'read:inventory'];

/** The agents that report to the Home card, and how the card names them */
export const TEAM_AGENTS = {
  'chief-of-staff': 'Chief of staff',
  finance: 'Finance',
  // Runs inside the Index (the nightly stock-check cron), not as a routine
  'stock-checker': 'Stock checker',
} as const;

export type TeamAgentId = keyof typeof TEAM_AGENTS;

export const TEAM_AGENT_IDS = Object.keys(TEAM_AGENTS) as [TeamAgentId, ...TeamAgentId[]];

/** A report older than this is shown as out of date, never as today's */
export const AGENT_STALE_HOURS = 36;

/** Team Tasks area that agent-made jobs are filed under */
export const AGENT_TASK_AREA = 'From agents';

/** Name of the key as listed with C&C's other API keys */
export const AGENT_KEY_NAME = 'Agent team';
