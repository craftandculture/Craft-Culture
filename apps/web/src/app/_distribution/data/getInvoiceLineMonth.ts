import { client } from '@/database/client';

/**
 * The month an outright invoice line belongs to, from its invoice date
 *
 * The same reading buildOutrightSales uses to put a line in a month, so a lock
 * on the line falls on the month the line was billed in.
 *
 * @example
 *   const month = await getInvoiceLineMonth(invoiceLineId); // '2026-11'
 *
 * @param invoiceLineId - The Zoho invoice line (zoho_invoice_line_items.id)
 * @returns YYYY-MM, or null for an unknown line
 */
const getInvoiceLineMonth = async (invoiceLineId: string) => {
  const [row] = await client<{ month: string | null }[]>`
    SELECT TO_CHAR(i.invoice_date, 'YYYY-MM') AS month
    FROM zoho_invoice_line_items l
    JOIN zoho_invoices i ON i.zoho_invoice_id = l.zoho_invoice_id
    WHERE l.id = ${invoiceLineId}
  `;

  return row?.month ?? null;
};

export default getInvoiceLineMonth;
