import { z } from 'zod';

import { client } from '@/database/client';
import { adminProcedure } from '@/lib/trpc/procedures';

import recordBuyEvent from '../data/recordBuyEvent';
import assertBuyingReady from '../utils/assertBuyingReady';

/**
 * Tick off a warehouse move a purpose change opened
 */
const markMoveDone = adminProcedure
  .input(z.object({ moveId: z.string().uuid() }))
  .mutation(async ({ input, ctx }) => {
    await assertBuyingReady();

    const [move] = await client<{ purchaseId: string; instruction: string }[]>`
      UPDATE buy_moves SET done_at = now(), done_by = ${ctx.user.id}
      WHERE id = ${input.moveId} AND done_at IS NULL
      RETURNING purchase_id AS "purchaseId", instruction
    `;
    if (move) await recordBuyEvent(move.purchaseId, `Warehouse move done: ${move.instruction}`, ctx.user);

    return { done: true };
  });

export default markMoveDone;
