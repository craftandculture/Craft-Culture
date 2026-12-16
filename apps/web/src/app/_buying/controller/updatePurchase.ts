import { TRPCError } from '@trpc/server';
import { z } from 'zod';

import { client } from '@/database/client';
import { adminProcedure } from '@/lib/trpc/procedures';

import recordBuyEvent from '../data/recordBuyEvent';
import assertBuyingReady from '../utils/assertBuyingReady';

/**
 * Change a purchase's details: route, expected date, why, supplier, invoice
 *
 * Plan only: nothing here touches stock, orders or Zoho, so it saves straight
 * away. Cancelling is refused once anything is on a shipment.
 */
const updatePurchase = adminProcedure
  .input(
    z.object({
      purchaseId: z.string().uuid(),
      route: z.enum(['coterie', 'direct_rak']).optional(),
      expectedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
      whyNote: z.string().max(2000).nullish(),
      supplierName: z.string().trim().min(1).max(200).optional(),
      invoiceNumber: z.string().trim().max(100).nullish(),
      invoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
      cancel: z.boolean().optional(),
    }),
  )
  .mutation(async ({ input, ctx }) => {
    await assertBuyingReady();

    const [purchase] = await client<{ number: string; cancelledAt: Date | null }[]>`
      SELECT number, cancelled_at AS "cancelledAt" FROM buy_purchases WHERE id = ${input.purchaseId}
    `;
    if (!purchase) throw new TRPCError({ code: 'NOT_FOUND', message: 'No such purchase' });

    if (input.cancel) {
      const [onShipment] = await client<{ n: number }[]>`
        SELECT COUNT(*)::int AS n FROM buy_line_shipments s
        JOIN buy_purchase_lines l ON l.id = s.line_id WHERE l.purchase_id = ${input.purchaseId}
      `;
      if ((onShipment?.n ?? 0) > 0) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: `${purchase.number} is already on a shipment, so it cannot be cancelled. Mark lines short instead.` });
      }
      await client`UPDATE buy_purchases SET cancelled_at = now(), updated_at = now() WHERE id = ${input.purchaseId}`;
      await recordBuyEvent(input.purchaseId, 'Cancelled', ctx.user);
      return { saved: true };
    }

    const changes: string[] = [];
    if (input.route) changes.push(`route ${input.route === 'coterie' ? 'via Coterie UK' : 'direct to RAK'}`);
    if (input.expectedAt !== undefined) changes.push(`expected ${input.expectedAt ?? 'not set'}`);
    if (input.whyNote !== undefined) changes.push('why I bought this');
    if (input.supplierName) changes.push(`supplier ${input.supplierName}`);
    if (input.invoiceNumber !== undefined) changes.push(`invoice ${input.invoiceNumber ?? 'cleared'}`);
    if (input.invoiceDate !== undefined) changes.push(`invoice date ${input.invoiceDate ?? 'cleared'}`);

    await client`
      UPDATE buy_purchases SET
        route = COALESCE(${input.route ?? null}, route),
        expected_at = CASE WHEN ${input.expectedAt !== undefined} THEN ${input.expectedAt ?? null}::date ELSE expected_at END,
        why_note = CASE WHEN ${input.whyNote !== undefined} THEN ${input.whyNote ?? null} ELSE why_note END,
        supplier_name = COALESCE(${input.supplierName ?? null}, supplier_name),
        invoice_number = CASE WHEN ${input.invoiceNumber !== undefined} THEN ${input.invoiceNumber ?? null} ELSE invoice_number END,
        invoice_date = CASE WHEN ${input.invoiceDate !== undefined} THEN ${input.invoiceDate ?? null}::date ELSE invoice_date END,
        updated_at = now()
      WHERE id = ${input.purchaseId}
    `;

    if (changes.length) await recordBuyEvent(input.purchaseId, `Changed ${changes.join(', ')}`, ctx.user);

    return { saved: true };
  });

export default updatePurchase;
