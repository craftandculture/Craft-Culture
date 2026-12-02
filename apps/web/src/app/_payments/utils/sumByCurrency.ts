import type { MoneyTotal } from '../types/Board';

const ORDER = ['AED', 'USD', 'GBP', 'EUR'];

/**
 * Add amounts up per currency, never across currencies
 *
 * @example
 *   sumByCurrency([{ currency: 'USD', amount: 1 }, { currency: 'AED', amount: 2 }]);
 *   // [{ currency: 'AED', amount: 2 }, { currency: 'USD', amount: 1 }]
 *
 * @param items - Anything with a currency and an amount
 * @returns One total per currency, AED first
 */
const sumByCurrency = (items: { currency: string; amount: number }[]) => {
  const totals = new Map<string, number>();
  for (const item of items) totals.set(item.currency, (totals.get(item.currency) ?? 0) + item.amount);

  const rank = (c: string) => (ORDER.includes(c) ? ORDER.indexOf(c) : ORDER.length);
  return [...totals.entries()]
    .map(([currency, amount]): MoneyTotal => ({ currency, amount: Math.round(amount * 100) / 100 }))
    .sort((a, b) => rank(a.currency) - rank(b.currency) || a.currency.localeCompare(b.currency));
};

export default sumByCurrency;
