import { TRPCError } from '@trpc/server';

import getHeldWineNames from '@/app/_logistics/data/getHeldWineNames';
import toValidLwin from '@/app/_logistics/utils/toValidLwin';
import { client } from '@/database/client';
import { teamProcedure } from '@/lib/trpc/procedures';
import logger from '@/utils/logger';

import matchLineLwin from '../data/matchLineLwin';
import recordBuyEvent from '../data/recordBuyEvent';
import createPurchaseSchema from '../schemas/createPurchaseSchema';
import assertBuyingReady from '../utils/assertBuyingReady';

/**
 * Save a supplier invoice as a purchase
 *
 * The lines are kept as the invoice billed them. A line that came without an
 * LWIN is matched against the register where there is one clear answer, so
 * it can be linked to the orders waiting for it. The same supplier invoice
 * twice is refused.
 *
 * @returns The new purchase's id and number
 */
const createPurchase = teamProcedure.input(createPurchaseSchema).mutation(async ({ input, ctx }) => {
  await assertBuyingReady();

  if (input.invoiceNumber) {
    const [existing] = await client<{ number: string }[]>`
      SELECT number FROM buy_purchases
      WHERE lower(supplier_name) = lower(${input.supplierName})
        AND lower(invoice_number) = lower(${input.invoiceNumber})
        AND cancelled_at IS NULL
    `;

    if (existing) {
      throw new TRPCError({
        code: 'CONFLICT',
        message: `${input.supplierName} invoice ${input.invoiceNumber} is already ${existing.number}. Nothing was added.`,
      });
    }
  }

  const held = await getHeldWineNames().catch(() => [] as { lwin7: string; name: string }[]);

  const lines = await Promise.all(
    input.lines.map(async (line) => {
      const given = toValidLwin(line.lwin);
      if (given) return { ...line, lwin18: given };
      try {
        return { ...line, lwin18: await matchLineLwin(line, held) };
      } catch (error) {
        logger.warn('Buying: LWIN match failed for a line', { line: line.productName, error });
        return { ...line, lwin18: null };
      }
    }),
  );

  const purchase = await client.begin(async (tx) => {
    const [seq] = await tx<{ n: string }[]>`SELECT nextval('buy_purchase_number_seq')::text AS n`;
    const number = `PUR-${String(seq?.n ?? '0').padStart(4, '0')}`;

    const [row] = await tx<{ id: string }[]>`
      INSERT INTO buy_purchases (
        number, supplier_name, invoice_number, invoice_date, currency, invoice_total,
        document_url, document_name, route, expected_at, why_note, warnings, created_by
      ) VALUES (
        ${number}, ${input.supplierName}, ${input.invoiceNumber ?? null}, ${input.invoiceDate ?? null},
        ${input.currency?.toUpperCase() ?? null}, ${input.invoiceTotal ?? null}, ${input.documentUrl ?? null},
        ${input.documentName ?? null}, ${input.route}, ${input.expectedAt ?? null}, ${input.whyNote ?? null},
        ${tx.json(input.warnings)}, ${ctx.user.id}
      )
      RETURNING id
    `;

    if (!row) throw new Error('The purchase was not saved');

    for (const [index, line] of lines.entries()) {
      await tx`
        INSERT INTO buy_purchase_lines (
          purchase_id, sort_order, product_name, producer, vintage, lwin18, bottle_size_ml,
          bottles_per_case, bottles, unit_price, line_total, source_item
        ) VALUES (
          ${row.id}, ${index}, ${line.productName}, ${line.producer ?? null}, ${line.vintage ?? null},
          ${line.lwin18}, ${line.bottleSizeMl}, ${line.bottlesPerCase ?? null}, ${line.bottles},
          ${line.unitPrice ?? null}, ${line.lineTotal ?? null},
          ${line.sourceItem ? tx.json(line.sourceItem as Parameters<typeof tx.json>[0]) : null}
        )
      `;
    }

    return { id: row.id, number };
  });

  await recordBuyEvent(
    purchase.id,
    `Created from ${input.supplierName}${input.invoiceNumber ? ` invoice ${input.invoiceNumber}` : ''}, ${lines.length} lines, ${lines.reduce((s, l) => s + l.bottles, 0)} bottles`,
    ctx.user,
  );

  return {
    ...purchase,
    matched: lines.filter((line) => line.lwin18).length,
    lines: lines.length,
  };
});

export default createPurchase;
