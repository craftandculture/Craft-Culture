import { TRPCError } from '@trpc/server';
import { and, eq, inArray, isNull } from 'drizzle-orm';

import db from '@/database/client';
import { stockCheckFixes, wmsCaseLabels, wmsStock } from '@/database/schema';

import writeStockCheckField from './writeStockCheckField';

const countersOf = (value: string | null) => {
  const parsed = JSON.parse(value ?? '{}') as { reserved?: number; available?: number };
  return { reserved: Number(parsed.reserved), available: Number(parsed.available) };
};

/**
 * Put back the value an automatic fix replaced
 *
 * Restores `before` only while the field still holds what the fix wrote: if
 * anyone has changed it since, their change stands and the undo is refused.
 * The undo is recorded on the fix line (who and when). A merge cannot be
 * undone this way, since the merged lines were deleted; its line lists them.
 *
 * @example
 *   await undoStockCheckFix(fixId, ctx.user.id);
 *
 * @param fixId - The fix line
 * @param userId - Who is undoing it
 * @returns The fix line's id and what was restored
 */
const undoStockCheckFix = async (fixId: string, userId: string) => {
  const [fix] = await db.select().from(stockCheckFixes).where(eq(stockCheckFixes.id, fixId));

  if (!fix) throw new TRPCError({ code: 'NOT_FOUND', message: 'No such fix' });
  if (fix.shadow || !fix.appliedAt) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'This change was never made, so there is nothing to undo' });
  }
  if (fix.undoneAt) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Already undone' });
  if (fix.field === 'merge') {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'A merge cannot be undone automatically. The lines it joined are listed under Before; split them by hand.',
    });
  }

  return db.transaction(async (tx) => {
    let restored = false;

    if (fix.field === 'counters') {
      const after = countersOf(fix.after);
      const before = countersOf(fix.before);
      const rows = await tx
        .update(wmsStock)
        .set({ reservedCases: before.reserved, availableCases: before.available, updatedAt: new Date() })
        .where(
          and(
            eq(wmsStock.id, fix.targetId),
            eq(wmsStock.reservedCases, after.reserved),
            eq(wmsStock.availableCases, after.available),
          ),
        )
        .returning({ id: wmsStock.id });
      restored = rows.length > 0;
    } else if (fix.field === 'retire_labels') {
      const ids = JSON.parse(fix.before ?? '[]') as string[];
      const rows = ids.length
        ? await tx
            .update(wmsCaseLabels)
            .set({ isActive: true, updatedAt: new Date() })
            .where(and(inArray(wmsCaseLabels.id, ids), eq(wmsCaseLabels.isActive, false)))
            .returning({ id: wmsCaseLabels.id })
        : [];
      restored = rows.length > 0;
    } else if (fix.field === 'not_for_sale') {
      const rows = await tx
        .update(wmsStock)
        .set({ notForSale: false, updatedAt: new Date() })
        .where(and(eq(wmsStock.id, fix.targetId), eq(wmsStock.notForSale, true)))
        .returning({ id: wmsStock.id });
      restored = rows.length > 0;
    } else {
      restored = await writeStockCheckField(tx, fix.targetTable, fix.targetId, fix.field, fix.after, fix.before);
    }

    if (!restored) {
      throw new TRPCError({
        code: 'CONFLICT',
        message: 'The value has changed since the fix, so it was left as it is',
      });
    }

    const [done] = await tx
      .update(stockCheckFixes)
      .set({ undoneAt: new Date(), undoneBy: userId })
      .where(and(eq(stockCheckFixes.id, fix.id), isNull(stockCheckFixes.undoneAt)))
      .returning({ id: stockCheckFixes.id });

    if (!done) throw new TRPCError({ code: 'CONFLICT', message: 'Already undone' });

    return { id: fix.id, field: fix.field, restored: fix.before };
  });
};

export default undoStockCheckFix;
