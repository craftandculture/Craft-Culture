import { TRPCError } from '@trpc/server';
import { z } from 'zod';

import { client } from '@/database/client';
import { adminProcedure } from '@/lib/trpc/procedures';

import getInvoiceLineMonth from '../data/getInvoiceLineMonth';
import assertOutrightMonthOpen from '../utils/assertOutrightMonthOpen';
import novemberRulesReady from '../utils/novemberRulesReady';
import tableReady from '../utils/tableReady';

/**
 * Say whose wine an outright invoice line was
 *
 * For a wine two or more partners hold (Gravida: Crurated and Michael; Heitz
 * Corton-Charlemagne 2019: Crurated and Alain), or a line with no pick on
 * record. The answer is kept against the invoice line, so it holds whenever
 * the month is read again.
 *
 * @param invoiceLineId - The Zoho invoice line
 * @param ownerPartnerId - The partner whose wine it was
 * @returns Confirmation
 */
const adminConfirmOutrightOwner = adminProcedure
  .input(
    z.object({
      invoiceLineId: z.string().uuid(),
      ownerPartnerId: z.string().uuid(),
      /*
        What the owner is owed per bottle, USD, where the warehouse never held
        the wine and so has no cost for it (Cult's INV-540, costed at Cult's
        own invoice UK-INV-043052). Null clears a cost set before.
      */
      costPerBottle: z.number().finite().min(0).max(1_000_000).nullish(),
      costNote: z.string().trim().max(300).nullish(),
    }),
  )
  .mutation(async ({ input, ctx }) => {
    if (!(await tableReady('cons_outright_owners'))) {
      throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message: 'Outright owners cannot be confirmed on this database yet.',
      });
    }

    const lineMonth = await getInvoiceLineMonth(input.invoiceLineId);

    if (lineMonth) await assertOutrightMonthOpen(lineMonth);

    if (input.costPerBottle !== undefined) {
      if (!(await novemberRulesReady())) {
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message: 'A cost cannot be set by hand until the latest migration has run.',
        });
      }

      await client`
        INSERT INTO cons_outright_owners
          (invoice_line_id, owner_partner_id, cost_per_bottle, cost_note, set_by, set_at)
        VALUES (${input.invoiceLineId}, ${input.ownerPartnerId}, ${input.costPerBottle ?? null},
                ${input.costNote || null}, ${ctx.user.id}, now())
        ON CONFLICT (invoice_line_id) DO UPDATE SET
          owner_partner_id = EXCLUDED.owner_partner_id,
          cost_per_bottle = EXCLUDED.cost_per_bottle,
          cost_note = EXCLUDED.cost_note,
          set_by = EXCLUDED.set_by,
          set_at = now()
      `;

      return { confirmed: true };
    }

    await client`
      INSERT INTO cons_outright_owners (invoice_line_id, owner_partner_id, set_by, set_at)
      VALUES (${input.invoiceLineId}, ${input.ownerPartnerId}, ${ctx.user.id}, now())
      ON CONFLICT (invoice_line_id) DO UPDATE SET
        owner_partner_id = EXCLUDED.owner_partner_id,
        set_by = EXCLUDED.set_by,
        set_at = now()
    `;

    return { confirmed: true };
  });

export default adminConfirmOutrightOwner;
