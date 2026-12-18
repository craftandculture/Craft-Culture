import { NextRequest, NextResponse } from 'next/server';

import getCurrentUser from '@/app/_auth/data/getCurrentUser';
import isTeamMember from '@/app/_teamTasks/utils/isTeamMember';
import { client } from '@/database/client';
import logger from '@/utils/logger';

const isoDate = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Every invoiced line in a date range, from the synced Zoho invoices
 *
 * GET /api/admin/sold-lines?from=2024-12-18&to=2026-12-18
 *
 * C&C admins only. Void and draft invoices are left out. Also says how many
 * invoices in the range have not had their lines read yet, so a gap shows.
 */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user || user.role !== 'admin' || !isTeamMember(user)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const from = searchParams.get('from') ?? '';
  const to = searchParams.get('to') ?? '';
  if (!isoDate.test(from) || !isoDate.test(to)) {
    return NextResponse.json({ error: 'from and to must be yyyy-mm-dd' }, { status: 400 });
  }

  try {
    const lines = await client`
      SELECT i.invoice_number AS "invoiceNumber", i.invoice_date::text AS "invoiceDate",
             i.customer_name AS "customer", i.status, i.currency_code AS "currency",
             i.reference_number AS "reference", i.subject, i.payment_terms AS "paymentTerms",
             l.line_order AS "lineOrder", l.item_type AS "itemType", l.sku, l.name,
             l.quantity::float8 AS quantity, l.unit, l.rate::float8 AS rate,
             l.item_total::float8 AS "itemTotal",
             so.salesorder_number AS "salesOrderNumber", soi.lwin18,
             pco.order_number AS "pcoNumber"
      FROM zoho_invoices i
      JOIN zoho_invoice_line_items l ON l.zoho_invoice_id = i.zoho_invoice_id
      LEFT JOIN zoho_sales_orders so ON so.zoho_salesorder_id = l.zoho_salesorder_id
      LEFT JOIN zoho_sales_order_items soi
        ON soi.sales_order_id = so.id AND soi.zoho_line_item_id = l.zoho_salesorder_item_id
      LEFT JOIN private_client_orders pco ON pco.id = so.private_client_order_id
      WHERE i.invoice_date BETWEEN ${from}::date AND ${to}::date
        AND i.status NOT IN ('void', 'draft')
      ORDER BY i.invoice_date, i.invoice_number, l.line_order
    `;

    const [coverage] = await client<{ invoices: number; withoutLines: number; earliest: string | null }[]>`
      SELECT count(*)::int AS invoices,
             count(*) FILTER (WHERE s.zoho_invoice_id IS NULL)::int AS "withoutLines",
             min(i.invoice_date)::text AS earliest
      FROM zoho_invoices i
      LEFT JOIN zoho_invoice_line_sync s ON s.zoho_invoice_id = i.zoho_invoice_id
      WHERE i.invoice_date BETWEEN ${from}::date AND ${to}::date
        AND i.status NOT IN ('void', 'draft')
    `;

    const missing = await client<{ invoiceNumber: string; invoiceDate: string; customer: string; total: number }[]>`
      SELECT i.invoice_number AS "invoiceNumber", i.invoice_date::text AS "invoiceDate",
             i.customer_name AS customer, i.total::float8 AS total
      FROM zoho_invoices i
      LEFT JOIN zoho_invoice_line_sync s ON s.zoho_invoice_id = i.zoho_invoice_id
      WHERE i.invoice_date BETWEEN ${from}::date AND ${to}::date
        AND i.status NOT IN ('void', 'draft') AND s.zoho_invoice_id IS NULL
      ORDER BY i.invoice_date
    `;

    return NextResponse.json({ from, to, coverage, missing, lines });
  } catch (error) {
    logger.error('Sold lines export failed', { error });
    return NextResponse.json({ error: 'Export failed' }, { status: 500 });
  }
}
