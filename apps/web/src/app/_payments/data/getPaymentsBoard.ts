import { and, desc, eq, gt, isNull, max, notInArray } from 'drizzle-orm';

import dubaiToday from '@/app/_teamTasks/utils/dubaiToday';
import db, { client } from '@/database/client';
import {
  paymentFollowups,
  paymentManualItems,
  paymentNotes,
  privateClientOrders,
  users,
  zohoBills,
  zohoInvoices,
} from '@/database/schema';
import logger from '@/utils/logger';

import type { Followup, ManualLine, PayableLine, PaymentNote, ReceivableLine, RecentPayment } from '../types/Board';
import buildBoard from '../utils/buildBoard';

const CLOSED = ['void', 'draft', 'paid'];

/** A reference or number that says consignment, e.g. a bill numbered "Consignment Stock" */
const SAYS_CONSIGNMENT = /consign/i;

/**
 * Invoice numbers the Distribution module has read as consignment
 *
 * Zoho's invoice list carries neither the subject nor the payment terms, so
 * the board cannot tell consignment from a sale on its own. Distribution reads
 * each City Drinks invoice in full and records its type, a person can set it
 * by hand there, and a sales order released as consignment says so too. Each
 * source is read on its own and may be missing; none can stop the board.
 */
const readConsignmentInvoices = async () => {
  const sources = await Promise.allSettled([
    client<{ ref: string }[]>`
      SELECT DISTINCT doc_ref AS ref FROM cons_movements
      WHERE kind = 'out' AND doc_ref IS NOT NULL AND COALESCE(invoice_type, 'consignment') = 'consignment'
    `,
    client<{ ref: string }[]>`
      SELECT doc_ref AS ref FROM cons_invoice_types WHERE invoice_type = 'consignment'
    `,
    client<{ ref: string }[]>`
      SELECT so.invoice_number AS ref FROM zoho_so_release_types rt
      JOIN zoho_sales_orders so ON so.id = rt.sales_order_id
      WHERE rt.release_type = 'consignment' AND so.invoice_number IS NOT NULL
    `,
    client<{ ref: string }[]>`
      SELECT doc_ref AS ref FROM cons_invoice_types WHERE invoice_type <> 'consignment'
    `,
  ]);

  const refs = (i: number) => {
    const result = sources[i];
    if (result?.status === 'fulfilled') return result.value.map((row) => row.ref);
    logger.warn('Payments: a consignment source could not be read', { source: i, error: String(result?.reason) });
    return [];
  };

  const consignment = new Set([...refs(0), ...refs(1), ...refs(2)]);
  // A type set by hand in Distribution is final, whichever way it goes
  for (const ref of refs(3)) consignment.delete(ref);
  return consignment;
};

/**
 * Payments Zoho recorded in the last 30 days, received and made
 *
 * Kept by the #payments-log cron, which reads Zoho's payment lists every 15
 * minutes, so showing them costs no Zoho calls. Empty until the columns that
 * hold the detail exist and the cron has run once.
 */
const readRecentPayments = async (today: string): Promise<RecentPayment[]> => {
  try {
    const rows = await client<
      { id: string; direction: 'received' | 'made'; party: string; amount: number; currency: string; paidOn: string; documents: string | null; reference: string | null }[]
    >`
      SELECT zoho_payment_id AS id, direction, party, amount::float8 AS amount,
             COALESCE(currency_code, 'AED') AS currency, to_char(paid_on, 'YYYY-MM-DD') AS "paidOn",
             documents, reference
      FROM zoho_payment_log
      WHERE paid_on >= ${today}::date - 30 AND party IS NOT NULL
      ORDER BY paid_on DESC, party
      LIMIT 500
    `;
    return rows.map((r) => ({ ...r, amount: Number(r.amount) }));
  } catch (error) {
    logger.warn('Payments: recent payments unreadable (has the migration run?)', { error: String(error) });
    return [];
  }
};

const isoDay = (d: Date | string | null) => (d ? (typeof d === 'string' ? d : d.toISOString()).slice(0, 10) : null);

/**
 * Everything the Payments screen shows, read and arranged in one go
 *
 * Invoices and bills come from the Zoho copies the crons keep current; the
 * team's statuses, notes and manual items from the payment tables. Those are
 * read separately and allowed to fail, so if their migration has not run the
 * screen still shows what is owed, with a banner, instead of going blank.
 *
 * @example
 *   const board = await getPaymentsBoard();
 *
 * @returns The board, today's Dubai date, sync times and whether notes loaded
 */
const getPaymentsBoard = async () => {
  const today = dubaiToday();

  const [invoiceRows, billRows, [invoiceSync], [billSync]] = await Promise.all([
    db
      .select({
        refId: zohoInvoices.zohoInvoiceId,
        number: zohoInvoices.invoiceNumber,
        customerName: zohoInvoices.customerName,
        invoiceDate: zohoInvoices.invoiceDate,
        dueDate: zohoInvoices.dueDate,
        balance: zohoInvoices.balance,
        currency: zohoInvoices.currencyCode,
        subject: zohoInvoices.subject,
        reference: zohoInvoices.referenceNumber,
        paymentTerms: zohoInvoices.paymentTerms,
        pcoNumber: privateClientOrders.orderNumber,
        pcoStatus: privateClientOrders.status,
        pcoDeliveredAt: privateClientOrders.deliveredAt,
      })
      .from(zohoInvoices)
      .leftJoin(privateClientOrders, eq(privateClientOrders.zohoInvoiceId, zohoInvoices.zohoInvoiceId))
      .where(and(gt(zohoInvoices.balance, 0), notInArray(zohoInvoices.status, CLOSED))),
    db
      .select({
        refId: zohoBills.zohoBillId,
        number: zohoBills.billNumber,
        vendorName: zohoBills.vendorName,
        billDate: zohoBills.billDate,
        dueDate: zohoBills.dueDate,
        balance: zohoBills.balance,
        currency: zohoBills.currencyCode,
        reference: zohoBills.referenceNumber,
      })
      .from(zohoBills)
      .where(and(gt(zohoBills.balance, 0), notInArray(zohoBills.status, CLOSED))),
    db.select({ at: max(zohoInvoices.lastSyncAt) }).from(zohoInvoices),
    db.select({ at: max(zohoBills.lastSyncAt) }).from(zohoBills),
  ]);

  const [consignmentRefs, recentPayments] = await Promise.all([readConsignmentInvoices(), readRecentPayments(today)]);

  // One invoice can carry more than one PCO; it is one invoice all the same
  const seen = new Set<string>();
  const receivables: ReceivableLine[] = [];
  for (const r of invoiceRows) {
    if (seen.has(r.refId)) continue;
    seen.add(r.refId);
    receivables.push({
      refId: r.refId,
      number: r.number,
      customerName: r.customerName,
      invoiceDate: isoDay(r.invoiceDate) ?? today,
      dueDate: isoDay(r.dueDate),
      balance: r.balance,
      currency: r.currency ?? 'USD',
      subject: r.subject,
      paymentTerms: r.paymentTerms,
      consignment: consignmentRefs.has(r.number) || SAYS_CONSIGNMENT.test(r.reference ?? ''),
      pco: r.pcoNumber
        ? { number: r.pcoNumber, status: r.pcoStatus ?? '', deliveredAt: r.pcoDeliveredAt?.toISOString() ?? null }
        : null,
    });
  }

  const payables: PayableLine[] = billRows.map((b) => ({
    refId: b.refId,
    number: b.number,
    vendorName: b.vendorName,
    billDate: b.billDate,
    dueDate: b.dueDate,
    balance: b.balance,
    currency: b.currency ?? 'USD',
    consignment: SAYS_CONSIGNMENT.test(`${b.number} ${b.reference ?? ''}`),
  }));

  let manual: ManualLine[] = [];
  let followups: Followup[] = [];
  let notes: PaymentNote[] = [];
  let ready = true;

  try {
    const [manualRows, followupRows, noteRows] = await Promise.all([
      db.select().from(paymentManualItems).where(isNull(paymentManualItems.settledAt)),
      db.select().from(paymentFollowups),
      db
        .select({
          id: paymentNotes.id,
          kind: paymentNotes.kind,
          refIds: paymentNotes.refIds,
          status: paymentNotes.status,
          body: paymentNotes.body,
          byName: users.name,
          at: paymentNotes.createdAt,
        })
        .from(paymentNotes)
        .leftJoin(users, eq(users.id, paymentNotes.userId))
        .orderBy(desc(paymentNotes.createdAt))
        .limit(2000),
    ]);

    manual = manualRows.map((m) => ({
      refId: m.id,
      direction: m.direction,
      counterparty: m.counterparty,
      reference: m.reference,
      amount: m.amount,
      currency: m.currencyCode,
      dueOn: m.dueOn,
    }));
    followups = followupRows.map((f) => ({
      kind: f.kind,
      refId: f.refId,
      status: f.status,
      nextChaseOn: f.nextChaseOn,
      waitingOn: f.waitingOn,
      updatedAt: f.updatedAt.toISOString(),
    }));
    notes = noteRows.map((n) => ({ ...n, at: n.at.toISOString() }));
  } catch (error) {
    ready = false;
    logger.error('Payments: follow-up tables unreadable (has the migration run?)', { error: String(error) });
  }

  return {
    ...buildBoard({ receivables, payables, manual, followups, notes, today }),
    recentPayments,
    today,
    ready,
    invoicesSyncedAt: invoiceSync?.at?.toISOString() ?? null,
    billsSyncedAt: billSync?.at?.toISOString() ?? null,
  };
};

export default getPaymentsBoard;
