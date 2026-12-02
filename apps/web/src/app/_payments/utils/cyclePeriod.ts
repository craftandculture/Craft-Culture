const pad = (n: number) => String(n).padStart(2, '0');

/**
 * The 21st-to-20th billing period an invoice date falls in, and its cheque date
 *
 * @example
 *   cyclePeriod('2026-11-03'); // { start: '2026-10-21', end: '2026-11-20', due: '2026-11-25' }
 *
 * @param invoiceDate - `YYYY-MM-DD`
 * @returns The period's first and last day and the 25th it is due
 */
const cyclePeriod = (invoiceDate: string) => {
  const [y = 0, m = 1, d = 1] = invoiceDate.split('-').map(Number);
  // Months counted from zero so the year rolls over by itself
  const startIndex = y * 12 + (m - 1) - (d >= 21 ? 0 : 1);
  const endIndex = startIndex + 1;
  const iso = (index: number, day: number) => `${Math.floor(index / 12)}-${pad((index % 12) + 1)}-${pad(day)}`;

  return { start: iso(startIndex, 21), end: iso(endIndex, 20), due: iso(endIndex, 25) };
};

export default cyclePeriod;
