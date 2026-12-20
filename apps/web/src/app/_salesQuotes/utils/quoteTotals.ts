import type { SalesQuoteLine } from '@/database/schema';

import prepareQuoteLine from './prepareQuoteLine';

/** The line fields the totals read; a saved line and a builder draft both fit */
export type TotalsLine = Pick<
  SalesQuoteLine,
  'wine' | 'vintage' | 'size' | 'pack' | 'avail' | 'qty' | 'busd' | 'region'
> &
  Partial<Pick<SalesQuoteLine, 'cusd' | 'oos' | 'lwin18'>>;

/**
 * The USD price of one ordering unit of a line, unrounded
 *
 * A bottle on a per-bottle quote (or a single bottle on a case quote), else a
 * case: the catalogue's case price where the line carries one, else the bottle
 * price times the pack.
 *
 * @param line - The quote line
 * @param orderUnit - Whether the quote is ordered per bottle or per case
 * @returns The price per unit the client orders in
 */
export const unitPriceUsd = (line: TotalsLine, orderUnit: string) => {
  const pack = Math.max(1, Number(line.pack) || 1);
  const bottleUsd = Number(line.busd) || 0;
  if (orderUnit === 'bottle' || pack <= 1) return bottleUsd;
  return line.cusd != null ? Number(line.cusd) : bottleUsd * pack;
};

/**
 * Summarise a quote for the dashboard and the builder
 *
 * `bottles` counts everything on offer, whereas `usd` values only the
 * pre-filled quantities — an open line with no quantity set contributes
 * availability but no value, matching what the quote page's own total shows.
 *
 * The value is the quantity the client page shows times the price of that
 * unit, so on a case quote it is cases times the case price. It multiplied the
 * case count by the bottle price, which put a case quote at a sixth of its
 * value on the dashboard.
 *
 * @example
 *   quoteTotals([{ …, pack: 6, qty: 12, busd: 100 }], 'case'); // { bottles, usd: 1200 }
 *
 * @param lines - The quote's lines
 * @param orderUnit - Whether the quote is ordered per bottle or per case
 * @returns Total bottles offered and the pre-filled value in USD
 */
const quoteTotals = (lines: TotalsLine[], orderUnit: string = 'bottle') => {
  let bottles = 0;
  let usd = 0;

  for (const line of lines) {
    const prepared = prepareQuoteLine(line as SalesQuoteLine, orderUnit);
    if (prepared.oos) continue;
    bottles += prepared.avail;
    usd += prepared.qty * unitPriceUsd(line, orderUnit);
  }

  return { bottles, usd: Math.round(usd * 100) / 100 };
};

export default quoteTotals;
