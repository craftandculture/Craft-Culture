import { sql } from 'drizzle-orm';

import db from '@/database/client';

import type { LedgerDiff } from '../utils/planLedgerReconcile';

/**
 * Every wine whose shelf and movement ledger disagree, as
 * `planLedgerReconcile` takes them
 *
 * Physical stock minus what the movements account for, per LWIN-18. Read by
 * the reconcile auto-fix and the nightly stock checker (which only reports
 * the wines that need a count).
 *
 * @example
 *   const plan = planLedgerReconcile(await getLedgerStockDiffs());
 *
 * @returns One diff per wine, zero diffs included
 */
const getLedgerStockDiffs = async () => {
  const ledgerVsStock = await db.execute(sql`
    SELECT COALESCE(m.lwin18, s.lwin18) AS lwin18,
           COALESCE(s.product_name, '') AS product_name,
           COALESCE(s.actual_cases, 0) - COALESCE(m.expected_cases, 0) AS diff,
           s.location_id
      FROM (
        SELECT lwin18, SUM(CASE movement_type
          WHEN 'receive' THEN quantity_cases WHEN 'count' THEN quantity_cases
          WHEN 'repack_in' THEN quantity_cases
          WHEN 'adjust' THEN CASE WHEN reason_code IS DISTINCT FROM 'stock_correction' THEN quantity_cases ELSE 0 END
          WHEN 'pick' THEN -quantity_cases WHEN 'repack_out' THEN -quantity_cases
          ELSE 0 END) AS expected_cases
        FROM wms_stock_movements GROUP BY lwin18
      ) m
      FULL OUTER JOIN (
        SELECT lwin18, SUM(quantity_cases) AS actual_cases,
               MAX(product_name) AS product_name,
               -- Postgres has no min(uuid); compare as text and cast back.
               MIN(location_id::text)::uuid AS location_id
        FROM wms_stock GROUP BY lwin18
      ) s ON s.lwin18 = m.lwin18
  `);

  const diffRows = (
    Array.isArray(ledgerVsStock)
      ? ledgerVsStock
      : ((ledgerVsStock as { rows?: unknown[] }).rows ?? [])
  ) as Array<{
    lwin18: string;
    product_name: string;
    diff: number | string;
    location_id: string | null;
  }>;

  return diffRows.map(
    (row): LedgerDiff => ({
      lwin18: String(row.lwin18),
      productName: String(row.product_name ?? ''),
      diff: Number(row.diff),
      locationId: row.location_id,
    }),
  );
};

export default getLedgerStockDiffs;
