import { and, eq, inArray, isNull } from 'drizzle-orm';

import { SELLABLE_STATUSES } from '@/app/_consignment/utils/mandateStatuses';
import repairStockCounters from '@/app/_wms/data/repairStockCounters';
import mergeDuplicateStockRows from '@/app/_wms/utils/mergeDuplicateStockRows';
import db from '@/database/client';
import {
  saleMandateLots,
  saleMandates,
  stockCheckFixes,
  wmsCaseLabels,
  wmsStock,
} from '@/database/schema';
import logger from '@/utils/logger';

import writeStockCheckField from './writeStockCheckField';
import type { StockCheckFix } from '../types/StockCheck';

/** At most this many "would fix" lines are kept per run */
const MAX_RECORDED = 1000;

const logRow = (runId: string, fix: StockCheckFix) => ({
  runId,
  checkKey: fix.checkKey,
  checkGroup: fix.group,
  targetTable: fix.targetTable,
  targetId: fix.targetId,
  stockId: fix.stockId,
  field: fix.field,
  before: fix.before,
  after: fix.after,
  what: fix.what,
});

/** Order: field fills first, then counters, then merges (which delete rows) */
const RANK: Record<string, number> = { counters: 1, merge: 2 };

/**
 * Apply the run's safe fixes, or record them as "would fix"
 *
 * Each fix runs on its own: a field is written in a transaction together
 * with its log line, and only if it still holds the value the scan saw, so a
 * change made since is never overwritten. Counters are repaired by
 * repairStockCounters and duplicates merged by mergeDuplicateStockRows, each
 * for that one row. A fix that cannot land is logged with the reason and the
 * rest carry on. Leftover case labels are retired only while still active
 * and sealed; a member's line is held only while no offer of theirs covers it.
 *
 * @example
 *   await applyStockCheckFixes(runId, plan.fixes, { apply: !shadow && !plan.capped });
 *
 * @param runId - The run the fixes belong to
 * @param fixes - The fixes the plan found
 * @param options.apply - False in shadow mode or when the cap held: record only
 * @returns How many were applied, skipped, or recorded as would-fix
 */
const applyStockCheckFixes = async (
  runId: string,
  fixes: StockCheckFix[],
  options: { apply: boolean },
) => {
  if (!options.apply) {
    const recorded = fixes.slice(0, MAX_RECORDED);
    for (let i = 0; i < recorded.length; i += 200) {
      await db
        .insert(stockCheckFixes)
        .values(recorded.slice(i, i + 200).map((fix) => ({ ...logRow(runId, fix), shadow: true })));
    }
    return { applied: 0, skipped: 0, recorded: recorded.length };
  }

  let applied = 0;
  let skipped = 0;
  const ordered = [...fixes].sort((a, b) => (RANK[a.field] ?? 0) - (RANK[b.field] ?? 0));

  const logSkip = async (fix: StockCheckFix, reason: string) => {
    skipped += 1;
    await db.insert(stockCheckFixes).values({ ...logRow(runId, fix), skippedReason: reason });
  };

  for (const fix of ordered) {
    try {
      if (fix.field === 'counters') {
        const changed = await repairStockCounters([fix.targetId]);
        if (!changed.length) {
          await logSkip(fix, 'Counts were already right by the time it ran');
          continue;
        }
        await db.insert(stockCheckFixes).values({ ...logRow(runId, fix), appliedAt: new Date() });
        applied += 1;
        continue;
      }

      if (fix.field === 'merge') {
        const { merged } = await mergeDuplicateStockRows({ keepIds: [fix.targetId] });
        if (!merged.length) {
          await logSkip(fix, 'The lines had changed, or one could not be merged cleanly');
          continue;
        }
        await db.insert(stockCheckFixes).values({ ...logRow(runId, fix), appliedAt: new Date() });
        applied += 1;
        continue;
      }

      if (fix.field === 'retire_labels') {
        const ids = JSON.parse(fix.before ?? '[]') as string[];
        const retired = ids.length
          ? await db
              .update(wmsCaseLabels)
              .set({ isActive: false, updatedAt: new Date() })
              .where(
                and(
                  inArray(wmsCaseLabels.id, ids),
                  eq(wmsCaseLabels.isActive, true),
                  isNull(wmsCaseLabels.openBottles),
                ),
              )
              .returning({ id: wmsCaseLabels.id })
          : [];
        if (!retired.length) {
          await logSkip(fix, 'The labels had already been retired or moved');
          continue;
        }
        await db.insert(stockCheckFixes).values({
          ...logRow(runId, fix),
          before: JSON.stringify(retired.map((label) => label.id)),
          appliedAt: new Date(),
        });
        applied += 1;
        continue;
      }

      if (fix.field === 'not_for_sale') {
        // An offer made since the scan wins: the member has chosen to sell
        const [listed] = await db
          .select({ id: saleMandateLots.id })
          .from(saleMandateLots)
          .innerJoin(saleMandates, eq(saleMandates.id, saleMandateLots.mandateId))
          .where(
            and(
              eq(saleMandateLots.stockId, fix.targetId),
              inArray(saleMandates.status, [...SELLABLE_STATUSES]),
            ),
          )
          .limit(1);
        if (listed) {
          await logSkip(fix, 'The member has offered this wine for sale since the scan');
          continue;
        }
        const held = await db.transaction(async (tx) => {
          const rows = await tx
            .update(wmsStock)
            .set({ notForSale: true, updatedAt: new Date() })
            .where(and(eq(wmsStock.id, fix.targetId), eq(wmsStock.notForSale, false)))
            .returning({ id: wmsStock.id });
          if (!rows.length) return false;
          await tx.insert(stockCheckFixes).values({ ...logRow(runId, fix), appliedAt: new Date() });
          return true;
        });
        if (held) applied += 1;
        else await logSkip(fix, 'Already held for the member');
        continue;
      }

      const done = await db.transaction(async (tx) => {
        const written = await writeStockCheckField(tx, fix.targetTable, fix.targetId, fix.field, fix.before, fix.after);
        if (!written) return false;
        await tx.insert(stockCheckFixes).values({ ...logRow(runId, fix), appliedAt: new Date() });
        return true;
      });

      if (done) applied += 1;
      else await logSkip(fix, 'The value had changed since the scan');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger.error('[StockCheck] A safe fix could not be applied', { fix, error: message });
      await logSkip(fix, `Could not apply: ${message.slice(0, 200)}`).catch(() => undefined);
    }
  }

  return { applied, skipped, recorded: 0 };
};

export default applyStockCheckFixes;
