import { client } from '@/database/client';

import assertMonthOpen from './assertMonthOpen';
import assertOutrightMonthOpen from './assertOutrightMonthOpen';
import paidOnReady from './paidOnReady';
import tableReady from './tableReady';

/**
 * Refuse a retype or re-owning of an invoice dated in an approved month
 *
 * An invoice's type and owner decide whose bottles its lines are, both for the
 * outlet's consignment settlement and for the month's outright sales, so a
 * change to an invoice dated in a month already approved (with this outlet,
 * or with any outlet for its outright sales) would move figures already
 * billed. Invoices dated in an open month can still be corrected.
 *
 * The month-wide outright lock applies only when the change touches outright:
 * the invoice feeds the month's outright sales now, or the change may make it.
 * Otherwise only this outlet's lock applies, so approving one outlet does not
 * stop staff classifying another outlet's invoices for the same month.
 *
 * @example
 *   await assertInvoiceMonthOpen(outletId, 'INV-000236', { becomesOutright: false });
 *
 * @param outletId - The outlet
 * @param docRef - Our invoice number, as the movement rows carry it
 * @param options.becomesOutright - Whether the change may make the invoice outright
 */
const assertInvoiceMonthOpen = async (
  outletId: string,
  docRef: string,
  { becomesOutright = false }: { becomesOutright?: boolean } = {},
) => {
  /*
    The invoice feeds the month's outright sales (buildOutrightSales) when no
    line of it is consignment, or a line is outright or a private client
    order, or a consignment line belongs to an owner paid on dispatch.
  */
  const dispatchOwner = (await paidOnReady())
    ? client`ow.consignment_paid_on = 'dispatch'`
    : client`false`;
  const invoiceType = (await tableReady('cons_invoice_types'))
    ? client`m.invoice_type`
    : client`NULL::text`;

  const [row] = await client<{ month: string | null; isOutright: boolean }[]>`
    SELECT (
      NOT EXISTS (
        SELECT 1
        FROM cons_movements m
        JOIN cons_arrangements a ON a.id = m.arrangement_id
        WHERE a.outlet_id = ${outletId} AND m.kind = 'out'
          AND UPPER(m.doc_ref) = UPPER(${docRef})
          AND COALESCE(${invoiceType}, 'consignment') NOT IN ('outright', 'pco')
      )
      OR EXISTS (
        SELECT 1
        FROM cons_movements m
        JOIN cons_arrangements a ON a.id = m.arrangement_id
        JOIN cons_owners ow ON ow.id = a.owner_id
        WHERE a.outlet_id = ${outletId} AND m.kind = 'out'
          AND UPPER(m.doc_ref) = UPPER(${docRef})
          AND (${invoiceType} IN ('outright', 'pco') OR ${dispatchOwner})
      )
    ) AS "isOutright",
    COALESCE(
      (SELECT TO_CHAR(MIN(m.doc_date), 'YYYY-MM')
       FROM cons_movements m
       JOIN cons_arrangements a ON a.id = m.arrangement_id
       WHERE a.outlet_id = ${outletId} AND m.kind = 'out'
         AND UPPER(m.doc_ref) = UPPER(${docRef})),
      (SELECT TO_CHAR(MIN(i.invoice_date), 'YYYY-MM')
       FROM zoho_invoices i
       WHERE UPPER(i.invoice_number) = UPPER(${docRef}))
    ) AS month
  `;

  if (!row?.month) return;

  await assertMonthOpen(outletId, row.month);

  if (becomesOutright || row.isOutright) {
    await assertOutrightMonthOpen(row.month);
  }
};

export default assertInvoiceMonthOpen;
