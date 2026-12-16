import { TRPCError } from '@trpc/server';
import { z } from 'zod';

import { client } from '@/database/client';
import { adminProcedure } from '@/lib/trpc/procedures';

import recordBuyEvent from '../data/recordBuyEvent';
import assertBuyingReady from '../utils/assertBuyingReady';

/**
 * Record what has happened to a line outside the Index's own flows: bottles
 * received at Coterie (until their feed arrives), or bottles the supplier
 * never sent (short).
 */
const setLineProgress = adminProcedure
  .input(
    z.object({
      lineId: z.string().uuid(),
      coterieBottles: z.number().int().min(0).optional(),
      shortBottles: z.number().int().min(0).optional(),
    }),
  )
  .mutation(async ({ input, ctx }) => {
    await assertBuyingReady();

    const [line] = await client<{ purchaseId: string; productName: string; bottles: number; landed: number }[]>`
      SELECT purchase_id AS "purchaseId", product_name AS "productName", bottles, landed_bottles AS landed
      FROM buy_purchase_lines WHERE id = ${input.lineId}
    `;
    if (!line) throw new TRPCError({ code: 'NOT_FOUND', message: 'No such purchase line' });

    if ((input.coterieBottles ?? 0) > line.bottles || (input.shortBottles ?? 0) + line.landed > line.bottles) {
      throw new TRPCError({ code: 'BAD_REQUEST', message: `The line has ${line.bottles} bottles.` });
    }

    await client`
      UPDATE buy_purchase_lines SET
        coterie_bottles = COALESCE(${input.coterieBottles ?? null}, coterie_bottles),
        short_bottles = COALESCE(${input.shortBottles ?? null}, short_bottles)
      WHERE id = ${input.lineId}
    `;

    const said = [
      input.coterieBottles !== undefined ? `${input.coterieBottles} received at Coterie` : null,
      input.shortBottles !== undefined ? `${input.shortBottles} short from the supplier` : null,
    ].filter(Boolean);
    await recordBuyEvent(line.purchaseId, `${line.productName}: ${said.join(', ')}`, ctx.user);

    return { saved: true };
  });

export default setLineProgress;
