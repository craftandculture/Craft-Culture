import { desc, eq, gte } from 'drizzle-orm';
import { z } from 'zod';

import db from '@/database/client';
import { stockCheckFixes } from '@/database/schema';
import { staffAdminProcedure } from '@/lib/trpc/procedures';

import stockCheckTablesReady from '../data/stockCheckTablesReady';

const DAY = 24 * 60 * 60 * 1000;

/**
 * The "Fixed overnight" list: every automatic change (or would-be change in
 * shadow mode) with before and after, newest first
 *
 * One run when `runId` is given, else the last 24 hours.
 *
 * @example
 *   const fixes = await trpcClient.stockCheck.getFixes.query({});
 */
const getFixes = staffAdminProcedure
  .input(z.object({ runId: z.string().uuid().optional() }).optional())
  .query(async ({ input }) => {
    if (!(await stockCheckTablesReady())) return [];

    const rows = await db
      .select({
        id: stockCheckFixes.id,
        runId: stockCheckFixes.runId,
        checkKey: stockCheckFixes.checkKey,
        group: stockCheckFixes.checkGroup,
        field: stockCheckFixes.field,
        before: stockCheckFixes.before,
        after: stockCheckFixes.after,
        what: stockCheckFixes.what,
        shadow: stockCheckFixes.shadow,
        appliedAt: stockCheckFixes.appliedAt,
        skippedReason: stockCheckFixes.skippedReason,
        undoneAt: stockCheckFixes.undoneAt,
        createdAt: stockCheckFixes.createdAt,
      })
      .from(stockCheckFixes)
      .where(
        input?.runId
          ? eq(stockCheckFixes.runId, input.runId)
          : gte(stockCheckFixes.createdAt, new Date(Date.now() - DAY)),
      )
      .orderBy(desc(stockCheckFixes.createdAt))
      .limit(1000);

    return rows.map((row) => ({
      ...row,
      appliedAt: row.appliedAt?.toISOString() ?? null,
      undoneAt: row.undoneAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      undoable: !!row.appliedAt && !row.undoneAt && !row.shadow && row.field !== 'merge',
    }));
  });

export default getFixes;
