import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';

import db from '@/database/client';
import { paymentManualItems, paymentNotes } from '@/database/schema';
import { staffAdminProcedure } from '@/lib/trpc/procedures';

/**
 * Mark a manual item settled, so it leaves the screen
 *
 * Only manual items: a Zoho invoice or bill leaves when Zoho records the
 * payment, so the books and the screen cannot disagree.
 *
 * @example
 *   await trpcClient.payments.settleItem.mutate({ id });
 */
const settleItem = staffAdminProcedure
  .input(z.object({ id: z.string().uuid() }))
  .mutation(async ({ input, ctx }) => {
    await db.transaction(async (tx) => {
      await tx
        .update(paymentManualItems)
        .set({ settledAt: new Date() })
        .where(and(eq(paymentManualItems.id, input.id), isNull(paymentManualItems.settledAt)));
      await tx.insert(paymentNotes).values({ kind: 'manual', refIds: [input.id], status: null, body: 'Marked settled', userId: ctx.user.id });
    });

    return { ok: true };
  });

export default settleItem;
