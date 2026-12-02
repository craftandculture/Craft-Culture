import { z } from 'zod';

import db from '@/database/client';
import { paymentFollowups, paymentManualItems, paymentNotes } from '@/database/schema';
import { staffAdminProcedure } from '@/lib/trpc/procedures';

import { SET_STATUSES } from '../types/Board';

/**
 * Add money owed that Zoho holds no invoice or bill for
 *
 * A refund of a duplicate payment, a supplier statement not yet entered. It
 * stays on the screen until someone marks it settled.
 *
 * @example
 *   await trpcClient.payments.addItem.mutate({
 *     direction: 'out', counterparty: 'Cru Wine', reference: 'Refund INV-000374',
 *     amount: 1732.8, currency: 'USD', dueOn: null, status: 'waiting_kevin', note: 'Duplicate payment',
 *   });
 */
const addItem = staffAdminProcedure
  .input(
    z.object({
      direction: z.enum(['in', 'out']),
      counterparty: z.string().trim().min(1).max(200),
      reference: z.string().trim().max(200).nullable(),
      amount: z.number().positive().max(100_000_000),
      currency: z.string().trim().toUpperCase().length(3),
      dueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
      status: z.enum(SET_STATUSES).nullable(),
      note: z.string().trim().min(1).max(2000),
    }),
  )
  .mutation(async ({ input, ctx }) => {
    const id = await db.transaction(async (tx) => {
      const [item] = await tx
        .insert(paymentManualItems)
        .values({
          direction: input.direction,
          counterparty: input.counterparty,
          reference: input.reference || null,
          amount: input.amount,
          currencyCode: input.currency,
          dueOn: input.dueOn,
          createdBy: ctx.user.id,
        })
        .returning({ id: paymentManualItems.id });

      if (!item) throw new Error('Manual item not created');

      await tx.insert(paymentFollowups).values({ kind: 'manual', refId: item.id, status: input.status, updatedBy: ctx.user.id });
      await tx.insert(paymentNotes).values({ kind: 'manual', refIds: [item.id], status: input.status, body: input.note, userId: ctx.user.id });

      return item.id;
    });

    return { id };
  });

export default addItem;
