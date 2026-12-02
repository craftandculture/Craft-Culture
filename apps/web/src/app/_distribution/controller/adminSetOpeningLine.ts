import { TRPCError } from '@trpc/server';
import { z } from 'zod';

import { client } from '@/database/client';
import { adminProcedure } from '@/lib/trpc/procedures';

import openingReady from '../utils/openingReady';

/**
 * Give one invoice line the bottles it still held at the opening
 *
 * The payment run's Codes tab says what each consignment line still held at
 * 30 September; a line it leaves out is treated as used up, and City Drinks'
 * later sales from it fall to their own stock unbilled. Macabrée 2022 on
 * INV-000260 was left out, so 6 bottles sold in November were billed at
 * nothing instead of $54.36 (Sophie, 2 Dec 2026). Uploading the tab again for
 * one line would replace every other line on that invoice, so a single line
 * is set here instead, at the same opening date as the rest. Re-run the month
 * afterwards so its sales draw from it.
 *
 * @param outletId - The outlet
 * @param outletCode - City Drinks' code for the wine (CDR…)
 * @param docRef - Our invoice the bottles came in on
 * @param wineName - The wine, as on that invoice line
 * @param leftBottles - Bottles the line still held at the opening
 * @returns The opening date it was set at
 */
const adminSetOpeningLine = adminProcedure
  .input(
    z.object({
      outletId: z.string().uuid(),
      outletCode: z.string().trim().min(3).max(40),
      docRef: z.string().trim().min(3).max(40),
      wineName: z.string().trim().min(3).max(300),
      leftBottles: z.number().finite().min(0).max(100_000),
    }),
  )
  .mutation(async ({ input }) => {
    if (!(await openingReady())) {
      throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message: 'No Codes tab opening has been loaded yet.',
      });
    }

    const [opening] = await client<{ openingAt: string | null }[]>`
      SELECT MAX(opening_at)::text AS "openingAt"
      FROM cons_outlet_codes
      WHERE outlet_id = ${input.outletId}
    `;

    if (!opening?.openingAt) {
      throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message: 'No Codes tab opening has been loaded for this outlet.',
      });
    }

    await client.begin(async (sql) => {
      await sql`
        DELETE FROM cons_outlet_codes
        WHERE outlet_id = ${input.outletId}
          AND UPPER(REGEXP_REPLACE(COALESCE(outlet_code, ''), '[^A-Za-z0-9]', '', 'g'))
              = UPPER(REGEXP_REPLACE(${input.outletCode}, '[^A-Za-z0-9]', '', 'g'))
          AND doc_ref = ${input.docRef}
      `;
      await sql`
        INSERT INTO cons_outlet_codes
          (outlet_id, outlet_code, wine_name, doc_ref, is_consignment,
           left_bottles, opening_at, source)
        VALUES
          (${input.outletId}, ${input.outletCode}, ${input.wineName}, ${input.docRef},
           true, ${input.leftBottles}, ${opening.openingAt}::date, 'by-hand')
      `;
    });

    return { openingAt: opening.openingAt, ...input };
  });

export default adminSetOpeningLine;
