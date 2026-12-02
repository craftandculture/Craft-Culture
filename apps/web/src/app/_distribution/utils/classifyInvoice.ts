export const INVOICE_TYPES = [
  'consignment',
  'prepaid',
  'outright',
  'pco',
] as const;

export type InvoiceType = (typeof INVOICE_TYPES)[number];

export interface ClassifyInvoiceInput {
  /** The type a person set on the page, which is final */
  setByHand?: string | null;
  /** The type the sales order was released as, which beats any tag */
  fromRelease?: string | null;
  /** Whether the subject, reference or payment terms say consignment */
  taggedConsignment: boolean;
  /** Whether the invoice belongs to a private client order */
  isPco: boolean;
}

export interface ClassifiedInvoice {
  type: InvoiceType;
  reason: string;
}

/** Plain words for each type, as the page shows them */
export const INVOICE_TYPE_LABELS: Record<InvoiceType, string> = {
  consignment: 'Consignment',
  prepaid: 'Prepaid by outlet',
  outright: 'Outright sale',
  pco: 'Private client order',
};

/**
 * What a sale against this invoice does to the money
 *
 * Only consignment moves money at settlement: City Drinks are billed and the
 * owner is paid. Prepaid and outright stock is already theirs, so a bottle
 * sold from it is neither billed nor paid, and a PCO was never consignment.
 *
 * @param type - The invoice type
 * @returns Whether bottles drawn from it are billed and paid
 */
export const settles = (type: string | null | undefined) =>
  !type || type === 'consignment';

/**
 * Decide what kind of invoice to an outlet this is
 *
 * The order is deliberate. A PCO invoice is outside consignment however it
 * was tagged or typed, since typing one by habit is exactly how a client's
 * order ends up drawn down by City Drinks' sales. Then a person's answer beats
 * the document, because it is set to correct the document. Then the consignment tag or terms.
 * Anything else billed to the outlet is an outright sale: their stock.
 *
 * Prepaid is never inferred. Nothing on a Zoho invoice distinguishes stock
 * City Drinks paid for in advance from stock they bought, so it is set by hand
 * — and seeded for INV-000195 to 197, the January Cru stock.
 *
 * @example
 *   classifyInvoice({ taggedConsignment: true, isPco: false }).type;
 *   // 'consignment'
 *
 * @param input - What is known about the invoice
 * @returns The type and why
 */
const classifyInvoice = ({
  setByHand,
  fromRelease,
  taggedConsignment,
  isPco,
}: ClassifyInvoiceInput): ClassifiedInvoice => {
  /*
    A private client order's invoice is never City Drinks stock, whatever was
    chosen for it: INV-000390, 447 and 450 (PCO-2026-00080, 91, 94) were set
    to outright by hand, and City Drinks' Reignots and Clos du Marquis sales
    were drawn from them as "already billed" instead of from the Rare and Cru
    consignment (Sophie, 2 Dec 2026). So the PCO is decided first.
  */
  if (isPco) return { type: 'pco', reason: 'Invoice of a private client order' };

  const chosen = INVOICE_TYPES.find((type) => type === setByHand);

  if (chosen) return { type: chosen, reason: 'Set by hand' };

  /*
    Decided when the goods went out (Sophie, 19 Nov 2026), so it beats
    whatever tag was or was not typed into Zoho afterwards.
  */
  const released = INVOICE_TYPES.find((type) => type === fromRelease);

  if (released) return { type: released, reason: 'Set at release' };

  if (taggedConsignment) {
    return { type: 'consignment', reason: 'Tagged consignment' };
  }

  return { type: 'outright', reason: 'No consignment tag or terms' };
};

export default classifyInvoice;
