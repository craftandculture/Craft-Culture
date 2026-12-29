import { client } from '@/database/client';

import { STOCK_CHECKS } from '../constants/stockCheckSettings';
import type { StockCheckGroup, StockCheckSeverity } from '../types/StockCheck';

const RANK: Record<string, number> = { red: 3, amber: 2, info: 1 };

/**
 * Open findings per group: how many, how many need a decision (everything
 * but the for-information ones), how many new since a moment, the worst
 * severity, and the check with the most
 *
 * The one count the Stock Explorer card, the Slack post and the agent report
 * all show, so they cannot disagree. Call only once the tables exist.
 *
 * @example
 *   const groups = await getOpenFindingCounts(runStartedAt);
 *
 * @param newSince - Findings first seen at or after this count as new
 * @returns Counts by group, only for groups with something open
 */
const getOpenFindingCounts = async (newSince?: Date) => {
  const since = (newSince ?? new Date(0)).toISOString();
  const rows = await client<
    { checkGroup: string; checkKey: string; severity: string; open: number; fresh: number }[]
  >`
    SELECT check_group AS "checkGroup", check_key AS "checkKey", severity,
           COUNT(*)::int AS open,
           COUNT(*) FILTER (WHERE first_seen >= ${since}::timestamp)::int AS fresh
      FROM stock_check_findings
     WHERE status = 'open'
     GROUP BY check_group, check_key, severity
  `;

  const groups: Partial<
    Record<
      StockCheckGroup,
      { open: number; decide: number; new: number; worst: StockCheckSeverity; top: string | null; topCount: number }
    >
  > = {};

  for (const row of rows) {
    const group = row.checkGroup as StockCheckGroup;
    const entry = groups[group] ?? {
      open: 0,
      decide: 0,
      new: 0,
      worst: 'info' as StockCheckSeverity,
      top: null,
      topCount: 0,
    };
    entry.open += row.open;
    if (row.severity !== 'info') entry.decide += row.open;
    entry.new += row.fresh;
    if ((RANK[row.severity] ?? 0) > (RANK[entry.worst] ?? 0)) entry.worst = row.severity as StockCheckSeverity;
    if (row.open > entry.topCount) {
      entry.topCount = row.open;
      entry.top = `${STOCK_CHECKS[row.checkKey]?.title ?? row.checkKey} (${row.open})`;
    }
    groups[group] = entry;
  }

  return groups;
};

export default getOpenFindingCounts;
