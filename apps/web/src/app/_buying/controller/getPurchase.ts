import { TRPCError } from '@trpc/server';
import { z } from 'zod';

import tableReady from '@/app/_distribution/utils/tableReady';
import { client } from '@/database/client';
import { adminProcedure } from '@/lib/trpc/procedures';

import getDistributors from '../data/getDistributors';
import getOpenDemand from '../data/getOpenDemand';
import loadPurchases from '../data/loadPurchases';
import wineKeyOf from '../utils/wineKeyOf';

/**
 * One purchase, its history and moves, and for each line the open orders
 * waiting for that wine, so linking is one click
 *
 * @param number - PUR-0014, or the purchase id
 */
const getPurchase = adminProcedure
  .input(z.object({ number: z.string().min(1).max(60) }))
  .query(async ({ input }) => {
    if (!(await tableReady('buy_events'))) {
      throw new TRPCError({ code: 'PRECONDITION_FAILED', message: 'Buying is not set up on this database yet.' });
    }

    const isId = /^[0-9a-f-]{36}$/i.test(input.number);
    const [row] = await client<{ id: string }[]>`
      SELECT id FROM buy_purchases WHERE ${isId ? client`id = ${input.number}::uuid` : client`upper(number) = upper(${input.number})`}
    `;
    if (!row) throw new TRPCError({ code: 'NOT_FOUND', message: `No purchase ${input.number}` });

    const [[purchase], demand, distributors, events, moves] = await Promise.all([
      loadPurchases({ ids: [row.id], includeCancelled: true }),
      getOpenDemand(),
      getDistributors(),
      client<{ id: string; text: string; byName: string | null; createdAt: Date }[]>`
        SELECT e.id, e.text, COALESCE(u.name, e.by_name) AS "byName", e.created_at AS "createdAt"
        FROM buy_events e LEFT JOIN users u ON u.id = e.by_user
        WHERE e.purchase_id = ${row.id}
        ORDER BY e.created_at DESC
      `,
      client<{ id: string; lineId: string | null; instruction: string; doneAt: Date | null; createdAt: Date }[]>`
        SELECT id, line_id AS "lineId", instruction, done_at AS "doneAt", created_at AS "createdAt"
        FROM buy_moves WHERE purchase_id = ${row.id} ORDER BY created_at DESC
      `,
    ]);

    if (!purchase) throw new TRPCError({ code: 'NOT_FOUND', message: `No purchase ${input.number}` });

    const suggestions = Object.fromEntries(
      purchase.lines.map((line) => {
        const key = wineKeyOf(line.lwin18, line.vintage);
        const linked = new Set(line.allocations.flatMap((a) => [a.pcoItemId, a.soItemId].filter(Boolean)));
        return [
          line.id,
          key
            ? demand.filter(
                (d) =>
                  d.key === key &&
                  !linked.has(d.pcoItemId ?? d.soItemId ?? '') &&
                  d.bottles - d.covered > 0,
              )
            : [],
        ];
      }),
    );

    return { purchase, suggestions, distributors, events, moves };
  });

export default getPurchase;
