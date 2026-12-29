import { and, desc, eq, gte, sql } from 'drizzle-orm';

import db from '@/database/client';
import { agentOutputs, stockCheckFixes } from '@/database/schema';
import { staffAdminProcedure } from '@/lib/trpc/procedures';

import { STOCK_CHECK_AGENT_ID } from '../constants/stockCheckSettings';
import getOpenFindingCounts from '../data/getOpenFindingCounts';
import stockCheckTablesReady from '../data/stockCheckTablesReady';
import getMyStockCheckGroups from '../utils/getMyStockCheckGroups';
import isStockCheckShadow from '../utils/isStockCheckShadow';

const DAY = 24 * 60 * 60 * 1000;

/**
 * The Stock checks card on Stock Explorer: counts only
 *
 * When the checker last ran, what it fixed (or would have, in shadow mode) in
 * the last 24 hours, and how many findings wait for a decision per group
 * (for-information findings are not counted), with how many are the signed-in
 * person's to decide.
 * Says `ready: false` until the tables exist, and the card stays hidden.
 *
 * @example
 *   const summary = await trpcClient.stockCheck.getSummary.query();
 */
const getSummary = staffAdminProcedure.query(async ({ ctx }) => {
  if (!(await stockCheckTablesReady())) return { ready: false as const };

  const since = new Date(Date.now() - DAY);

  const [[lastRun], [fixed], groups] = await Promise.all([
    db
      .select({ at: agentOutputs.createdAt })
      .from(agentOutputs)
      .where(and(eq(agentOutputs.agentId, STOCK_CHECK_AGENT_ID), eq(agentOutputs.type, 'report')))
      .orderBy(desc(agentOutputs.createdAt))
      .limit(1),
    db
      .select({
        applied: sql<number>`COUNT(*) FILTER (WHERE ${stockCheckFixes.appliedAt} IS NOT NULL AND ${stockCheckFixes.undoneAt} IS NULL)::int`,
        wouldFix: sql<number>`COUNT(*) FILTER (WHERE ${stockCheckFixes.shadow})::int`,
      })
      .from(stockCheckFixes)
      .where(gte(stockCheckFixes.createdAt, since)),
    getOpenFindingCounts(),
  ]);

  const total = Object.values(groups).reduce((sum, g) => sum + (g?.decide ?? 0), 0);
  const myGroups = getMyStockCheckGroups(ctx.user.email);
  const mine = myGroups.reduce((sum, group) => sum + (groups[group]?.decide ?? 0), 0);

  return {
    ready: true as const,
    shadow: isStockCheckShadow(),
    lastRunAt: lastRun?.at.toISOString() ?? null,
    fixedRecently: Number(fixed?.applied ?? 0),
    wouldFixRecently: Number(fixed?.wouldFix ?? 0),
    needsDecision: total,
    mine,
    myGroups,
    groups: Object.fromEntries(
      Object.entries(groups)
        .filter(([, g]) => g!.decide > 0)
        .map(([group, g]) => [group, { open: g!.decide, worst: g!.worst }]),
    ),
  };
});

export default getSummary;
