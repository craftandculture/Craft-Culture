import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';

import db from '@/database/client';
import { stockCheckFindings } from '@/database/schema';
import { staffAdminProcedure } from '@/lib/trpc/procedures';

import stockCheckTablesReady from '../data/stockCheckTablesReady';
import type { StockCheckAction, StockCheckContext, StockCheckGroup, StockCheckSeverity } from '../types/StockCheck';
import getMyStockCheckGroups from '../utils/getMyStockCheckGroups';

/**
 * The open findings, worst first, for the one-card-at-a-time review
 *
 * @example
 *   const queue = await trpcClient.stockCheck.getQueue.query({ group: 'pack' });
 */
const getQueue = staffAdminProcedure
  .input(
    z
      .object({
        group: z.enum(['identity', 'pack', 'owner', 'price', 'boe', 'repack']).optional(),
        /** Only the groups the signed-in person looks after */
        mine: z.boolean().optional(),
      })
      .optional(),
  )
  .query(async ({ ctx, input }) => {
    if (!(await stockCheckTablesReady())) return [];
    const myGroups = input?.mine ? getMyStockCheckGroups(ctx.user.email) : null;
    if (myGroups && !myGroups.length) return [];

    const rows = await db
      .select({
        id: stockCheckFindings.id,
        checkKey: stockCheckFindings.checkKey,
        group: stockCheckFindings.checkGroup,
        severity: stockCheckFindings.severity,
        stockId: stockCheckFindings.stockId,
        title: stockCheckFindings.title,
        what: stockCheckFindings.what,
        advice: stockCheckFindings.advice,
        actions: stockCheckFindings.actions,
        context: stockCheckFindings.context,
        firstSeen: stockCheckFindings.firstSeen,
      })
      .from(stockCheckFindings)
      .where(
        and(
          eq(stockCheckFindings.status, 'open'),
          input?.group ? eq(stockCheckFindings.checkGroup, input.group) : undefined,
          myGroups ? inArray(stockCheckFindings.checkGroup, myGroups) : undefined,
        ),
      )
      .orderBy(
        sql`CASE ${stockCheckFindings.severity} WHEN 'red' THEN 0 WHEN 'amber' THEN 1 ELSE 2 END`,
        asc(stockCheckFindings.checkGroup),
        asc(stockCheckFindings.checkKey),
        asc(stockCheckFindings.firstSeen),
      )
      .limit(500);

    return rows.map((row) => ({
      ...row,
      group: row.group as StockCheckGroup,
      severity: row.severity as StockCheckSeverity,
      actions: (row.actions ?? []) as StockCheckAction[],
      context: (row.context ?? {}) as StockCheckContext,
      firstSeen: row.firstSeen.toISOString(),
    }));
  });

export default getQueue;
