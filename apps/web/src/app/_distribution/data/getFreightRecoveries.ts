import { client } from '@/database/client';

import buildOutrightSales from './buildOutrightSales';
import type { OutrightLine } from './buildOutrightSales';
import novemberRulesReady from '../utils/novemberRulesReady';

const round2 = (value: number) => Math.round(value * 100) / 100;

/** The months from one YYYY-MM up to, not including, another */
const monthsBetween = (from: string, until: string) => {
  const months: string[] = [];
  let [year, month] = from.split('-').map(Number) as [number, number];

  while (`${year}-${String(month).padStart(2, '0')}` < until && months.length < 60) {
    months.push(`${year}-${String(month).padStart(2, '0')}`);
    month += 1;

    if (month > 12) {
      month = 1;
      year += 1;
    }
  }

  return months;
};

/**
 * Freight recovered from each owner this month, within what is left to recover
 *
 * Alain: $7.40 per 75cl ($14.80 magnum, $29.60 jeroboam) on sales after his
 * first settlement, until the $1,087.50 of his second shipment is back. A line
 * of its own on the statement with the balance still to recover (Sophie, 1 Dec
 * 2026), so the months before are read again to know what is left. One
 * function for the statement page and the month's Zoho bills, so the two
 * cannot disagree.
 *
 * @example
 *   const recoveries = await getFreightRecoveries('2026-11', outright.lines);
 *   recoveries.get(alainPartnerId); // { amount: 66.6, left: 1020.9 }
 *
 * @param month - YYYY-MM
 * @param lines - The month's outright lines, from buildOutrightSales
 * @returns Per owner partner: the amount recovered this month (positive) and what is left after it
 */
const getFreightRecoveries = async (month: string, lines: OutrightLine[]) => {
  const result = new Map<string, { amount: number; left: number }>();

  if (!(await novemberRulesReady())) return result;

  const owners = await client<{ partnerId: string; total: number; from: string }[]>`
    SELECT partner_id AS "partnerId", freight_recovery_total::float8 AS total,
           TO_CHAR(freight_recovery_from, 'YYYY-MM') AS "from"
    FROM cons_owners
    WHERE partner_id IS NOT NULL AND freight_recovery_total > 0
      AND freight_recovery_from IS NOT NULL
  `;

  for (const owner of owners) {
    if (owner.from > month) continue;

    const dueOf = (monthLines: OutrightLine[]) =>
      monthLines
        .filter((line) => line.ownerPartnerId === owner.partnerId)
        .reduce((sum, line) => sum + line.freightRecovery, 0);

    let recoveredBefore = 0;

    for (const earlier of monthsBetween(owner.from, month)) {
      const stillOwed = Math.max(0, owner.total - recoveredBefore);

      recoveredBefore += Math.min(stillOwed, dueOf((await buildOutrightSales(earlier)).lines));
    }

    const left = Math.max(0, owner.total - recoveredBefore);
    const amount = Math.min(left, dueOf(lines));

    if (amount > 0) {
      result.set(owner.partnerId, { amount: round2(amount), left: round2(left - amount) });
    }
  }

  return result;
};

export default getFreightRecoveries;
