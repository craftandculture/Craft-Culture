import statusLabel from './statusLabel';
import type { PaymentGroup } from '../types/Board';

const cell = (value: string | number | null) => {
  const text = value === null ? '' : String(value);
  // Quote everything; a leading = + - @ would be read as a formula by Excel
  return `"${(/^[=+\-@]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
};

/**
 * The rows on screen as a CSV, one line per invoice, bill or item
 *
 * @example
 *   const csv = buildPaymentsCsv(groups);
 *
 * @param groups - The rows being shown
 * @returns CSV text
 */
const buildPaymentsCsv = (groups: PaymentGroup[]) => {
  const header = ['Direction', 'Counterparty', 'Number', 'Date', 'Due', 'Currency', 'Amount', 'Status', 'Next chase', 'Last note'];
  const lines = groups.flatMap((g) =>
    g.lines.map((l) => [
      g.side === 'in' ? 'Money in' : 'Money out',
      g.name,
      l.number,
      l.date,
      l.dueOn,
      g.currency,
      l.amount,
      statusLabel(g.status),
      g.nextChaseOn,
      g.notes[0]?.body ?? null,
    ]),
  );
  return [header, ...lines].map((row) => row.map(cell).join(',')).join('\n');
};

export default buildPaymentsCsv;
