import { TRPCError } from '@trpc/server';
import { z } from 'zod';

import { client } from '@/database/client';
import { teamProcedure } from '@/lib/trpc/procedures';
import { createBill } from '@/lib/zoho/bills';
import { searchContacts } from '@/lib/zoho/contacts';

import loadPurchases from '../data/loadPurchases';
import recordBuyEvent from '../data/recordBuyEvent';
import assertBuyingReady from '../utils/assertBuyingReady';

/**
 * Raise the supplier's bill in Zoho Books from the invoice already read, so
 * Finance never keys it in again (Kevin, 14 Dec 2026)
 *
 * The bill is created as a draft for Finance to check and approve. The vendor
 * is the supplier's partner record where it has a Zoho vendor, otherwise the
 * one Zoho vendor whose name matches; anything less certain is refused with
 * the reason. A purchase that already has a bill is never billed twice.
 *
 * Without `confirm` nothing is sent and the effects are returned.
 */
const createZohoBill = teamProcedure
  .input(z.object({ purchaseId: z.string().uuid(), confirm: z.boolean().default(false) }))
  .mutation(async ({ input, ctx }) => {
    await assertBuyingReady();

    const [purchase] = await loadPurchases({ ids: [input.purchaseId] });
    if (!purchase) throw new TRPCError({ code: 'NOT_FOUND', message: 'No such purchase' });
    if (purchase.zohoBillId) {
      return { refused: `Already billed in Zoho as ${purchase.zohoBillNumber ?? purchase.zohoBillId}.`, effects: [], billNumber: null };
    }
    if (!purchase.invoiceNumber) {
      return { refused: 'Add the supplier invoice number first; Zoho uses it as the bill number.', effects: [], billNumber: null };
    }

    let vendorId: string | null = null;
    let vendorName: string | null = null;

    if (purchase.supplierPartnerId) {
      const [partner] = await client<{ vendorId: string | null; name: string }[]>`
        SELECT zoho_vendor_id AS "vendorId", business_name AS name FROM partners WHERE id = ${purchase.supplierPartnerId}
      `;
      vendorId = partner?.vendorId ?? null;
      vendorName = partner?.name ?? null;
    }

    if (!vendorId) {
      const contacts = (await searchContacts(purchase.supplierName)).filter(
        (c) => c.contact_type === 'vendor' && c.status !== 'inactive',
      );
      const exact = contacts.filter(
        (c) => c.contact_name.trim().toLowerCase() === purchase.supplierName.trim().toLowerCase(),
      );
      const pick = exact.length === 1 ? exact[0] : contacts.length === 1 ? contacts[0] : null;

      if (!pick) {
        return {
          refused: contacts.length
            ? `Zoho has ${contacts.length} vendors like "${purchase.supplierName}" (${contacts.slice(0, 3).map((c) => c.contact_name).join(', ')}). Rename the supplier on this purchase to match one exactly.`
            : `"${purchase.supplierName}" is not a vendor in Zoho Books. Ask Finance to add them, then try again.`,
          effects: [],
          billNumber: null,
        };
      }
      vendorId = pick.contact_id;
      vendorName = pick.contact_name;
    }

    const lineItems = purchase.lines.map((line) => {
      const rate = line.unitPrice ?? (line.lineTotal && line.bottles ? line.lineTotal / line.bottles : 0);
      return {
        name: `${line.productName}${line.vintage && !line.productName.includes(String(line.vintage)) ? ` ${line.vintage}` : ''}`.slice(0, 100),
        description: [purchase.number, line.lwin18].filter(Boolean).join(' · '),
        quantity: line.bottles,
        rate: Math.round(rate * 10000) / 10000,
      };
    });
    const total = lineItems.reduce((sum, l) => sum + l.quantity * l.rate, 0);

    const effects = [
      `Create a draft bill in Zoho Books for ${vendorName}: ${purchase.invoiceNumber}, ${lineItems.length} lines, ${purchase.currency ?? ''} ${total.toLocaleString('en-GB', { maximumFractionDigits: 2 })}.`,
      'Finance checks and approves it in Zoho. Nothing is paid.',
      ...(purchase.invoiceTotal && Math.abs(purchase.invoiceTotal - total) > 1
        ? [`Lines add up to ${total.toFixed(2)}, the invoice says ${purchase.invoiceTotal.toFixed(2)}. Finance should check before approving.`]
        : []),
    ];

    if (!input.confirm) return { refused: null, effects, billNumber: null };

    const bill = await createBill({
      vendor_id: vendorId,
      bill_number: purchase.invoiceNumber,
      reference_number: purchase.number,
      date: purchase.invoiceDate ?? new Date().toISOString().slice(0, 10),
      line_items: lineItems,
      notes: `Supplier invoice ${purchase.invoiceNumber}, recorded in the Index as ${purchase.number}.`,
    });

    await client`
      UPDATE buy_purchases SET zoho_bill_id = ${bill.bill_id}, zoho_bill_number = ${bill.bill_number ?? purchase.invoiceNumber}, updated_at = now()
      WHERE id = ${purchase.id}
    `;
    await recordBuyEvent(purchase.id, `Draft bill created in Zoho Books for ${vendorName}`, ctx.user);

    return { refused: null, effects, billNumber: bill.bill_number ?? purchase.invoiceNumber };
  });

export default createZohoBill;
