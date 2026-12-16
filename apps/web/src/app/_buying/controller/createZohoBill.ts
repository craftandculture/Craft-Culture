import { TRPCError } from '@trpc/server';
import { z } from 'zod';

import { client } from '@/database/client';
import { staffAdminProcedure } from '@/lib/trpc/procedures';
import { createBill, listBills } from '@/lib/zoho/bills';
import { getContact, searchContacts } from '@/lib/zoho/contacts';
import logger from '@/utils/logger';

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
 * the reason. A purchase that already has a bill is never billed twice: the
 * purchase is claimed before Zoho is called, and a bill Zoho already holds
 * under this invoice number for the vendor is linked rather than duplicated.
 * The vendor's Zoho currency must be the invoice's currency, or the bill would
 * carry the invoice's figures in the wrong currency.
 *
 * Staff admins only: a bill is a payable, which is not a warehouse job.
 *
 * Without `confirm` nothing is sent and the effects are returned.
 */

/** Marks a purchase whose bill is being created, so a second press cannot raise another */
const PENDING = 'pending';

const createZohoBill = staffAdminProcedure
  .input(z.object({ purchaseId: z.string().uuid(), confirm: z.boolean().default(false) }))
  .mutation(async ({ input, ctx }) => {
    await assertBuyingReady();

    const [purchase] = await loadPurchases({ ids: [input.purchaseId] });
    if (!purchase) throw new TRPCError({ code: 'NOT_FOUND', message: 'No such purchase' });
    // A claim older than ten minutes was left by a request that died: carry on and take it over below
    if (purchase.zohoBillId === PENDING && !purchase.zohoBillStale) {
      return { refused: 'A Zoho bill for this purchase is being created now. Refresh in a minute.', effects: [], billNumber: null };
    }
    if (purchase.zohoBillId && purchase.zohoBillId !== PENDING) {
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

    /*
      Zoho bills a vendor in the vendor's own currency, and the bill takes no
      currency of its own. A EUR invoice raised against a GBP vendor would book
      the euro figures as pounds, so a mismatch is refused (audit 15 Dec 2026).
    */
    const invoiceCurrency = purchase.currency?.trim().toUpperCase() || null;
    if (!invoiceCurrency) {
      return { refused: 'Set the invoice currency on this purchase first, so the bill can be checked against the vendor in Zoho.', effects: [], billNumber: null };
    }
    const vendor = await getContact(vendorId);
    const vendorCurrency = vendor?.currency_code?.trim().toUpperCase() || null;
    if (!vendorCurrency) {
      return { refused: `Could not read the currency of ${vendorName} in Zoho Books. Ask Finance to check the vendor, then try again.`, effects: [], billNumber: null };
    }
    if (vendorCurrency !== invoiceCurrency) {
      return {
        refused: `The invoice is in ${invoiceCurrency} but ${vendorName} is set up in Zoho Books in ${vendorCurrency}. Ask Finance to bill it under a ${invoiceCurrency} vendor, or correct the invoice currency here.`,
        effects: [],
        billNumber: null,
      };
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

    /*
      Claim the purchase before Zoho is called. Two presses, two staff or a
      retry after a timeout all passed the check above together and raised two
      bills. A claim left behind by a request that died is taken over after ten
      minutes.
    */
    const claimed = await client<{ id: string }[]>`
      UPDATE buy_purchases SET zoho_bill_id = ${PENDING}, zoho_bill_number = ${PENDING}, updated_at = now()
      WHERE id = ${purchase.id}
        AND (zoho_bill_id IS NULL OR (zoho_bill_id = ${PENDING} AND updated_at < now() - interval '10 minutes'))
      RETURNING id
    `;
    if (claimed.length === 0) {
      return { refused: 'This purchase is already billed in Zoho, or a bill is being created now. Refresh to see it.', effects: [], billNumber: null };
    }

    /* A bill Zoho already holds for this vendor and invoice number, if any */
    const billVendorId = vendorId;
    const invoiceNumber = purchase.invoiceNumber;
    const findExisting = async () => {
      const { bills } = await listBills({ vendorId: billVendorId, billNumber: invoiceNumber });
      return bills.find((b) => b.status !== 'void' && b.bill_number === invoiceNumber) ?? null;
    };

    const link = async (billId: string, billNumber: string) => {
      await client`
        UPDATE buy_purchases SET zoho_bill_id = ${billId}, zoho_bill_number = ${billNumber}, updated_at = now()
        WHERE id = ${purchase.id}
      `;
    };

    const unclaim = async () => {
      await client`
        UPDATE buy_purchases SET zoho_bill_id = NULL, zoho_bill_number = NULL, updated_at = now()
        WHERE id = ${purchase.id} AND zoho_bill_id = ${PENDING}
      `;
    };

    let billId: string;
    let billNumber: string;
    let linkedExisting = false;

    try {
      const existing = await findExisting();

      if (existing) {
        billId = existing.bill_id;
        billNumber = existing.bill_number;
        linkedExisting = true;
      } else {
        const bill = await createBill({
          vendor_id: vendorId,
          bill_number: purchase.invoiceNumber,
          reference_number: purchase.number,
          date: purchase.invoiceDate ?? new Date().toISOString().slice(0, 10),
          line_items: lineItems,
          notes: `Supplier invoice ${purchase.invoiceNumber}, recorded in the Index as ${purchase.number}.`,
        });

        if (!bill?.bill_id) {
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Zoho did not return a bill. Nothing was raised.' });
        }
        billId = bill.bill_id;
        billNumber = bill.bill_number ?? purchase.invoiceNumber;
      }
    } catch (error) {
      /*
        Zoho may have created the bill and lost the reply. Look once more
        before letting go of the claim, or the next press raises a second bill.
      */
      const [found] = await Promise.allSettled([findExisting()]);
      if (found?.status === 'fulfilled' && found.value) {
        await link(found.value.bill_id, found.value.bill_number);
        await recordBuyEvent(purchase.id, `Draft bill linked from Zoho Books for ${vendorName}`, ctx.user);
        return { refused: null, effects, billNumber: found.value.bill_number };
      }

      logger.error('[Buying] Zoho bill not created', {
        purchaseId: purchase.id,
        error: error instanceof Error ? error.message : String(error),
      });
      await unclaim();
      throw error;
    }

    await link(billId, billNumber);
    await recordBuyEvent(
      purchase.id,
      linkedExisting
        ? `Existing Zoho bill ${billNumber} linked for ${vendorName}`
        : `Draft bill created in Zoho Books for ${vendorName}`,
      ctx.user,
    );

    return { refused: null, effects, billNumber };
  });

export default createZohoBill;
