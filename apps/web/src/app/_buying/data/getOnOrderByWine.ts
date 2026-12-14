import tableReady from '@/app/_distribution/utils/tableReady';
import { client } from '@/database/client';

import wineKeyOf from '../utils/wineKeyOf';

/**
 * Bottles bought but not yet landed, by wine, for the reorder watch: "24 on
 * order · PUR-0014 · ETA 22 Dec", so nobody sources it again
 *
 * @returns Per wine key (LWIN7 + vintage): the open purchases and what for
 */
const getOnOrderByWine = async () => {
  const byWine = new Map<string, { number: string; bottles: number; expectedAt: string | null; forWhom: string }[]>();
  if (!(await tableReady('buy_events'))) return byWine;

  const rows = await client<
    { number: string; lwin18: string | null; vintage: number | null; bottles: number; expectedAt: string | null; purpose: string | null; distributorName: string | null }[]
  >`
    SELECT p.number, l.lwin18, l.vintage, to_char(p.expected_at, 'YYYY-MM-DD') AS "expectedAt",
           COALESCE(a.bottles, l.bottles - l.landed_bottles - l.short_bottles) AS bottles,
           a.purpose, a.distributor_name AS "distributorName"
    FROM buy_purchase_lines l
    JOIN buy_purchases p ON p.id = l.purchase_id
    LEFT JOIN buy_allocations a ON a.line_id = l.id
    WHERE p.cancelled_at IS NULL AND l.landed_bottles + l.short_bottles < l.bottles
  `;

  for (const row of rows) {
    const key = wineKeyOf(row.lwin18, row.vintage);
    if (!key || row.bottles <= 0) continue;
    const forWhom =
      row.purpose === 'replenish' || row.purpose === 'consign' || row.purpose === 'preorder'
        ? `${row.purpose === 'replenish' ? 'replenish' : row.purpose === 'consign' ? 'consign' : 'pre-order'} ${row.distributorName ?? ''}`.trim()
        : row.purpose === 'private_client'
          ? 'private client'
          : 'stock';
    byWine.set(key, [...(byWine.get(key) ?? []), { number: row.number, bottles: row.bottles, expectedAt: row.expectedAt, forWhom }]);
  }

  return byWine;
};

export default getOnOrderByWine;
