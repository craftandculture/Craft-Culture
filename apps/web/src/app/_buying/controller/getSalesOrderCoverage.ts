import { z } from 'zod';

import tableReady from '@/app/_distribution/utils/tableReady';
import { client } from '@/database/client';
import { teamProcedure } from '@/lib/trpc/procedures';

/**
 * For a list of Zoho sales orders, the purchases buying wine for them, so a
 * short order reads "Covered by PUR-0014" instead of looking forgotten
 *
 * @param soIds - The orders on screen
 * @returns Per order: purchase number and bottles
 */
const getSalesOrderCoverage = teamProcedure
  .input(z.object({ soIds: z.array(z.string().uuid()).max(500) }))
  .query(async ({ input }) => {
    if (input.soIds.length === 0 || !(await tableReady('buy_events'))) return {};

    const rows = await client<{ soId: string; number: string; bottles: number; landed: boolean }[]>`
      SELECT a.so_id AS "soId", p.number, SUM(a.bottles)::int AS bottles,
             BOOL_AND(l.landed_bottles + l.short_bottles >= l.bottles) AS landed
      FROM buy_allocations a
      JOIN buy_purchase_lines l ON l.id = a.line_id
      JOIN buy_purchases p ON p.id = l.purchase_id
      WHERE a.so_id = ANY(${input.soIds}::uuid[]) AND p.cancelled_at IS NULL
      GROUP BY a.so_id, p.number
    `;

    const bySo: Record<string, { number: string; bottles: number; landed: boolean }[]> = {};
    for (const row of rows) (bySo[row.soId] ??= []).push({ number: row.number, bottles: row.bottles, landed: row.landed });

    return bySo;
  });

export default getSalesOrderCoverage;
