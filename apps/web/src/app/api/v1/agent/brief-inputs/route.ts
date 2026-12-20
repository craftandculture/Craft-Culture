import { AGENT_READ_PERMISSION } from '@/app/_agentTeam/constants/agentTeam';
import getBriefInputs from '@/app/_agentTeam/data/getBriefInputs';
import withAgentKey from '@/app/_agentTeam/utils/withAgentKey';

export const dynamic = 'force-dynamic';

/**
 * GET /api/v1/agent/brief-inputs
 *
 * What the Chief of staff and Finance agents read each run: the Payments
 * board, low stock at each API outlet, Team Tasks waiting on Kevin, and open
 * freight quote requests. Agent keys only (C&C's own record, `agent:read`).
 *
 * @example
 *   GET /api/v1/agent/brief-inputs
 *   Authorization: Bearer cc_live_xxxxxxxxxxxxxxxx
 */
export const GET = withAgentKey('/api/v1/agent/brief-inputs', AGENT_READ_PERMISSION, () => getBriefInputs());
