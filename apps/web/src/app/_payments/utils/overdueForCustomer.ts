import squashCompanyName from '@/app/_lpo/utils/squashCompanyName';

import type { PaymentGroup } from '../types/Board';

/** Starts the release refusal that the screen answers with "Release anyway" */
export const OVERDUE_WARNING_PREFIX = 'Overdue invoices:';

/**
 * A customer's overdue money on the Payments board, as one sentence
 *
 * The board decides what is overdue — beyond the invoice's terms, with the
 * standing arrangements in customerRule (Centaurus's monthly cycle, City
 * Drinks' pay-on-delivery) applied and consignment and very old items kept
 * apart — so a release warns on exactly what Finance is chasing. Matched on
 * the name with punctuation and legal suffixes squashed, as the LPO tool
 * matches Zoho customers, because the board is keyed by name.
 *
 * @example
 *   overdueForCustomer(board.groups, 'CD General Trading LLC');
 *   // 'Overdue invoices: CD General Trading LLC has 2 overdue invoices, USD 12,400, the oldest 41 days past due.'
 *
 * @param groups - The Payments board's rows
 * @param customerName - The order's Zoho customer name
 * @param options.amounts - Include the sums owed: off for warehouse operators,
 *   who do not see the Payments board
 * @returns The warning, or null when nothing is overdue
 */
const overdueForCustomer = (
  groups: PaymentGroup[],
  customerName: string,
  options: { amounts?: boolean } = {},
) => {
  const wanted = squashCompanyName(customerName);
  if (!wanted) return null;

  const rows = groups.filter(
    (g) => g.side === 'in' && g.overdue && squashCompanyName(g.name) === wanted,
  );
  if (!rows.length) return null;

  const invoices = rows.reduce((n, g) => n + g.lines.length, 0);
  const byCurrency = new Map<string, number>();
  for (const g of rows) byCurrency.set(g.currency, (byCurrency.get(g.currency) ?? 0) + g.amount);
  const amounts = [...byCurrency]
    .map(([currency, amount]) => `${currency} ${Math.round(amount).toLocaleString('en-US')}`)
    .join(' + ');
  const oldest = Math.max(...rows.map((g) => g.overdueDays ?? 0));

  const withAmounts = options.amounts ?? true;

  return (
    `${OVERDUE_WARNING_PREFIX} ${customerName} has ${invoices} overdue invoice${invoices === 1 ? '' : 's'}` +
    `${withAmounts ? `, ${amounts}` : ''}` +
    `${oldest > 0 ? `, the oldest ${oldest} day${oldest === 1 ? '' : 's'} past due` : ''}.`
  );
};

export default overdueForCustomer;
