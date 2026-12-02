import { sql } from 'drizzle-orm';
import { z } from 'zod';

import db from '@/database/client';
import { paymentFollowups, paymentNotes } from '@/database/schema';
import { staffAdminProcedure } from '@/lib/trpc/procedures';

import { SET_STATUSES } from '../types/Board';

/**
 * Record what the team has done about a row: status, note and next chase
 *
 * Written against every invoice or bill in the row, so the state survives
 * the row regrouping (an invoice becoming overdue, another joining the
 * period). The note is stored once, naming them all.
 *
 * @example
 *   await trpcClient.payments.logAction.mutate({
 *     kind: 'invoice', refIds: ['4687...'], status: 'requested',
 *     note: 'Email to Nayana', nextChaseOn: '2026-12-04', waitingOn: null,
 *   });
 */
const logAction = staffAdminProcedure
  .input(
    z.object({
      kind: z.enum(['invoice', 'bill', 'manual']),
      refIds: z.array(z.string().min(1)).min(1).max(500),
      status: z.enum(SET_STATUSES).nullable(),
      note: z.string().trim().min(1).max(2000),
      nextChaseOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
      waitingOn: z.string().trim().max(200).nullable(),
    }),
  )
  .mutation(async ({ input, ctx }) => {
    await db.transaction(async (tx) => {
      await tx
        .insert(paymentFollowups)
        .values(
          input.refIds.map((refId) => ({
            kind: input.kind,
            refId,
            status: input.status,
            nextChaseOn: input.nextChaseOn,
            waitingOn: input.waitingOn || null,
            updatedBy: ctx.user.id,
          })),
        )
        .onConflictDoUpdate({
          target: [paymentFollowups.kind, paymentFollowups.refId],
          set: {
            status: sql`excluded.status`,
            nextChaseOn: sql`excluded.next_chase_on`,
            waitingOn: sql`excluded.waiting_on`,
            updatedBy: sql`excluded.updated_by`,
            updatedAt: sql`now()`,
          },
        });

      await tx.insert(paymentNotes).values({
        kind: input.kind,
        refIds: input.refIds,
        status: input.status,
        body: input.note,
        userId: ctx.user.id,
      });
    });

    return { ok: true };
  });

export default logAction;
