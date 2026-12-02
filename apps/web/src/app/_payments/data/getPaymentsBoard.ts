import { and, desc, eq, gt, isNull, max, notInArray } from 'drizzle-orm';

import dubaiToday from '@/app/_teamTasks/utils/dubaiToday';
import db from '@/database/client';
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

import type { Followup, ManualLine, PayableLine, PaymentNote, ReceivableLine } from '../types/Board';
import buildBoard from '../utils/buildBoard';

const CLOSED = ['void', 'draft', 'paid'];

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
      })
      .from(zohoBills)
      .where(and(gt(zohoBills.balance, 0), notInArray(zohoBills.status, CLOSED))),
    db.select({ at: max(zohoInvoices.lastSyncAt) }).from(zohoInvoices),
    db.select({ at: max(zohoBills.lastSyncAt) }).from(zohoBills),
  ]);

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
    today,
    ready,
    invoicesSyncedAt: invoiceSync?.at?.toISOString() ?? null,
    billsSyncedAt: billSync?.at?.toISOString() ?? null,
  };
};

export default getPaymentsBoard;
