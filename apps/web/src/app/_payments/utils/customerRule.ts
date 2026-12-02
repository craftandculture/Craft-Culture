/**
 * The standing payment arrangement with a customer, where it is not the
 * invoice's own due date
 *
 * - `cycle`: Centaurus is billed 21st to 20th and pays the whole period by
 *   cheque on the 25th, so its invoices stand together as one period.
 * - `on_delivery`: a City Drinks PCO invoice falls due when the order is
 *   delivered, so it is on hold until then.
 *
 * Matched by name, as the business knows them, so a renamed Zoho contact
 * still matches as long as the name does.
 *
 * @example
 *   customerRule('Centaurus Trading LLC'); // 'cycle'
 *
 * @param customerName - The Zoho customer name
 * @returns The rule, or null for ordinary terms
 */
const customerRule = (customerName: string) => {
  if (/centaurus/i.test(customerName)) return 'cycle' as const;
  if (/city\s*drinks/i.test(customerName)) return 'on_delivery' as const;
  return null;
};

export default customerRule;
