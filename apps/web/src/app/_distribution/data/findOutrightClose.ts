import type { Sql } from 'postgres';

import { client } from '@/database/client';

import tableReady from '../utils/tableReady';

/**
 * The approval that billed a month's outright sales, if any
 *
 * Outright sales, private client orders, owners paid on dispatch and freight
 * recovery are month-wide: they belong to no outlet. They are billed once, by
 * the first outlet approval of the month that finds nobody has billed them.
 * That approval records its own outlet as `outrightBilledWith`; a later one
 * records the outlet that did. Approvals from before this rule carry no
 * `outrightBilledWith` and all billed outright, so they count too.
 *
 * Only a close that actually billed outright is returned. If that close is
 * removed (its Zoho invoice failed), a close that deferred to it does not
 * stand in for it, so the next approval bills the outright sales again.
 *
 * One definition, read by the approval itself (inside its lock, through `sql`)
 * and by every lock on outright figures, so the two cannot disagree.
 *
 * @example
 *   const close = await findOutrightClose('2026-11');
 *   close?.outletName; // 'City Drinks'
 *
 * @param month - YYYY-MM
 * @param sql - The connection or transaction to read through
 * @returns The outlet and date of that approval, or null while nobody has billed them
 */
const findOutrightClose = async (month: string, sql: Sql = client) => {
  if (!(await tableReady('cons_month_closes'))) return null;

  const [close] = await sql<
    { outletId: string; outletName: string; approvedAt: string }[]
  >`
    SELECT c.outlet_id AS "outletId", o.name AS "outletName",
           c.approved_at::text AS "approvedAt"
    FROM cons_month_closes c
    JOIN cons_outlets o ON o.id = c.outlet_id
    WHERE c.month = ${month}
      AND (c.figures->>'outrightBilledWith' IS NULL
           OR c.figures->>'outrightBilledWith' = c.outlet_id::text)
    ORDER BY c.approved_at, c.outlet_id
    LIMIT 1
  `;

  return close ?? null;
};

export default findOutrightClose;
