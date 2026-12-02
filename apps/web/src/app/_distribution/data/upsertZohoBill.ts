import { client } from '@/database/client';
import type { ZohoBill } from '@/lib/zoho/types';

/**
 * Store one Zoho bill in zoho_bills, inserting or updating by its Zoho id
 *
 * The one definition of how a bill is stored, shared by the full sync
 * (Distribution) and the open-bills cron (Payments), so the two can never
 * write different shapes into the same table.
 *
 * @example
 *   await upsertZohoBill(bill);
 *
 * @param bill - The bill as Zoho returns it
 */
const upsertZohoBill = async (bill: ZohoBill) => {
  const row = {
    zoho_bill_id: bill.bill_id,
    bill_number: bill.bill_number,
    zoho_vendor_id: bill.vendor_id ?? null,
    vendor_name: bill.vendor_name,
    status: bill.status,
    bill_date: bill.date,
    due_date: bill.due_date || null,
    reference_number: bill.reference_number ?? null,
    notes: bill.notes ?? null,
    sub_total: bill.sub_total ?? 0,
    total: bill.total ?? 0,
    balance: bill.balance ?? 0,
    currency_code: bill.currency_code ?? null,
    line_items: JSON.stringify(bill.line_items ?? []),
    last_sync_at: new Date().toISOString(),
  };

  await client`
    INSERT INTO zoho_bills ${client(row)}
    ON CONFLICT (zoho_bill_id) DO UPDATE SET
      bill_number = EXCLUDED.bill_number,
      vendor_name = EXCLUDED.vendor_name,
      status = EXCLUDED.status,
      bill_date = EXCLUDED.bill_date,
      due_date = EXCLUDED.due_date,
      reference_number = EXCLUDED.reference_number,
      notes = EXCLUDED.notes,
      sub_total = EXCLUDED.sub_total,
      total = EXCLUDED.total,
      balance = EXCLUDED.balance,
      currency_code = EXCLUDED.currency_code,
      line_items = EXCLUDED.line_items,
      last_sync_at = EXCLUDED.last_sync_at,
      updated_at = NOW()
  `;
};

export default upsertZohoBill;
