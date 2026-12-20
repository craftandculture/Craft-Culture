import { AGENT_STALE_HOURS } from '../constants/agentTeam';

/**
 * How old an agent's last report is, and whether it is too old to show as
 * current
 *
 * The Intelligence briefs were dropped because they read like today's news
 * weeks after they were written. The Home card uses this so an agent that has
 * stopped reporting says so instead.
 *
 * @example
 *   describeReportAge(new Date('2026-12-20T03:00:00Z'), new Date('2026-12-21T17:00:00Z'));
 *   // { hours: 38, stale: true }
 *
 * @param reportedAt - When the report was stored
 * @param now - The time to judge it against
 * @returns Whole hours since the report, and whether that is past the limit
 */
const describeReportAge = (reportedAt: Date, now: Date) => {
  const hours = Math.max(0, Math.floor((now.getTime() - reportedAt.getTime()) / 3_600_000));

  return { hours, stale: hours >= AGENT_STALE_HOURS };
};

export default describeReportAge;
