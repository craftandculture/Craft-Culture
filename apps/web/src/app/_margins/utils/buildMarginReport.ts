import { PEGGED } from '@/app/_logistics/utils/resolveFxToUsd';
import { lwinPakKeyOf } from '@/app/_wms/utils/lwinPakKey';

/** One synced Zoho invoice line, with its invoice */
export interface MarginInputLine {
  invoiceNumber: string;
  invoiceDate: string;
  customerName: string;
  currency: string;
  sku: string | null;
  name: string;
  /** Zoho quantity: cases of the pack in the SKU */
  quantity: number;
  rate: number;
  itemTotal: number | null;
}

export interface MarginRow {
  key: string;
  label: string;
  revenueUsd: number;
  /** Cost of the lines that have one */
  costUsd: number;
  /** Revenue of the lines that have a cost, which the margin is taken on */
  costedRevenueUsd: number;
  /** Margin on the costed lines, as a % of their price; null with none costed */
  marginPct: number | null;
  lines: number;
  /** Lines with no known cost: their revenue is left out of the margin */
  noCostLines: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The pack from an LWIN18's third segment, or null when it is not one */
const packOf = (sku: string) => {
  const parts = sku.split('-');
  if (parts.length !== 4) return null;
  const pack = Number(parts[2]);
  return Number.isInteger(pack) && pack > 0 ? pack : null;
};

const finish = (row: Omit<MarginRow, 'marginPct'>): MarginRow => ({
  ...row,
  revenueUsd: round2(row.revenueUsd),
  costUsd: round2(row.costUsd),
  costedRevenueUsd: round2(row.costedRevenueUsd),
  marginPct:
    row.costedRevenueUsd > 0
      ? ((row.costedRevenueUsd - row.costUsd) / row.costedRevenueUsd) * 100
      : null,
});

/**
 * Margin per invoice, customer and month from synced Zoho invoice lines
 *
 * Revenue is the line total in USD (pegged currencies converted at the house
 * peg; any other currency is counted apart and left out). Cost is the bottles
 * on the line — cases times the pack in the SKU — times the wine's landed cost
 * per bottle. A line whose SKU is not an LWIN, or whose wine has no landed
 * cost, is "no cost": its revenue is shown but kept out of the margin, so an
 * uncosted line never reads as 100% profit.
 *
 * Margin is on the selling price ((price − cost) ÷ price), never a mark-up.
 *
 * @example
 *   const report = buildMarginReport(lines, new Map([['1012781-2012-00750', 90]]));
 *   report.customers[0].marginPct; // 10
 *
 * @param lines - Synced invoice lines with their invoice
 * @param landed - Landed cost per bottle by pack-agnostic key (lwinPakKeyOf)
 * @returns Rows per invoice, customer and month, and the overall figure
 */
const buildMarginReport = (lines: MarginInputLine[], landed: Map<string, number>) => {
  const invoices = new Map<string, Omit<MarginRow, 'marginPct'> & { date: string; customer: string }>();
  const customers = new Map<string, Omit<MarginRow, 'marginPct'>>();
  const months = new Map<string, Omit<MarginRow, 'marginPct'>>();
  const total: Omit<MarginRow, 'marginPct'> = {
    key: 'all',
    label: 'All invoices',
    revenueUsd: 0,
    costUsd: 0,
    costedRevenueUsd: 0,
    lines: 0,
    noCostLines: 0,
  };
  let otherCurrencyLines = 0;

  const blank = (key: string, label: string) => ({
    key,
    label,
    revenueUsd: 0,
    costUsd: 0,
    costedRevenueUsd: 0,
    lines: 0,
    noCostLines: 0,
  });

  for (const line of lines) {
    const fx = PEGGED[(line.currency || 'USD').toUpperCase()];
    if (fx == null) {
      otherCurrencyLines += 1;
      continue;
    }
    if (!(line.quantity > 0)) continue;

    const revenue = (line.itemTotal ?? line.quantity * line.rate) * fx;
    const pack = line.sku ? packOf(line.sku) : null;
    const perBottle = line.sku && pack ? landed.get(lwinPakKeyOf(line.sku)) : undefined;
    const cost = perBottle != null && pack ? perBottle * pack * line.quantity : null;

    const invoice =
      invoices.get(line.invoiceNumber) ??
      { ...blank(line.invoiceNumber, line.invoiceNumber), date: line.invoiceDate, customer: line.customerName };
    invoices.set(line.invoiceNumber, invoice);
    const customer = customers.get(line.customerName) ?? blank(line.customerName, line.customerName);
    customers.set(line.customerName, customer);
    const month = line.invoiceDate.slice(0, 7);
    const inMonth = months.get(month) ?? blank(month, month);
    months.set(month, inMonth);

    for (const row of [invoice, customer, inMonth, total]) {
      row.revenueUsd += revenue;
      row.lines += 1;
      if (cost == null) {
        row.noCostLines += 1;
      } else {
        row.costUsd += cost;
        row.costedRevenueUsd += revenue;
      }
    }
  }

  return {
    invoices: [...invoices.values()]
      .map((row) => ({ ...finish(row), date: row.date, customer: row.customer }))
      .sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key)),
    customers: [...customers.values()].map(finish).sort((a, b) => b.revenueUsd - a.revenueUsd),
    months: [...months.values()].map(finish).sort((a, b) => b.key.localeCompare(a.key)),
    total: finish(total),
    otherCurrencyLines,
  };
};

export default buildMarginReport;
