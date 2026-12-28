import { and, eq, inArray, notInArray, sql } from 'drizzle-orm';

import db from '@/database/client';
import { stockCheckFindings } from '@/database/schema';

import type { StockCheckFinding } from '../types/StockCheck';

/**
 * Keep the findings table in step with what this run found
 *
 * One row per problem (check + record), so a problem is never queued twice.
 * A found problem is refreshed and stays as it is, except that:
 * - a dismissed one reopens only when its fingerprint (the values it was
 *   judged on) has changed, so a dismissal sticks until the row does
 * - a resolved one reopens
 *
 * Every open or dismissed problem of a check that ran and did not find it
 * again is resolved. A check left out of `ranChecks` (e.g. Zoho was
 * unreachable) resolves nothing.
 *
 * @example
 *   await syncStockCheckFindings(plan.findings, ranCheckKeys);
 *
 * @param findings - What the run found
 * @param ranChecks - Every check key that ran this time
 * @returns How many were new, reopened, and resolved
 */
const syncStockCheckFindings = async (findings: StockCheckFinding[], ranChecks: string[]) => {
  const now = new Date();
  const nowIso = now.toISOString();
  let created = 0;

  for (let i = 0; i < findings.length; i += 200) {
    const chunk = findings.slice(i, i + 200);
    const rows = await db
      .insert(stockCheckFindings)
      .values(
        chunk.map((f) => ({
          checkKey: f.checkKey,
          recordKey: f.recordKey,
          checkGroup: f.group,
          severity: f.severity,
          stockId: f.stockId,
          title: f.title,
          what: f.what,
          advice: f.advice,
          actions: f.actions,
          context: { ...f.context },
          status: 'open',
          rowFingerprint: f.fingerprint,
          firstSeen: now,
          lastSeen: now,
        })),
      )
      .onConflictDoUpdate({
        target: [stockCheckFindings.checkKey, stockCheckFindings.recordKey],
        set: {
          checkGroup: sql`excluded.check_group`,
          severity: sql`excluded.severity`,
          stockId: sql`excluded.stock_id`,
          title: sql`excluded.title`,
          what: sql`excluded.what`,
          advice: sql`excluded.advice`,
          actions: sql`excluded.actions`,
          context: sql`excluded.context`,
          lastSeen: sql`${nowIso}::timestamp`,
          status: sql`CASE
            WHEN ${stockCheckFindings.status} = 'dismissed'
             AND ${stockCheckFindings.rowFingerprint} IS NOT DISTINCT FROM excluded.row_fingerprint
              THEN 'dismissed'
            ELSE 'open' END`,
          resolvedAt: sql`CASE
            WHEN ${stockCheckFindings.status} = 'dismissed'
             AND ${stockCheckFindings.rowFingerprint} IS NOT DISTINCT FROM excluded.row_fingerprint
              THEN ${stockCheckFindings.resolvedAt}
            ELSE NULL END`,
          rowFingerprint: sql`excluded.row_fingerprint`,
          updatedAt: sql`${nowIso}::timestamp`,
        },
      })
      .returning({ firstSeen: stockCheckFindings.firstSeen });
    created += rows.filter((row) => row.firstSeen.getTime() === now.getTime()).length;
  }

  // Not found again by a check that ran: the problem has cleared
  let resolved = 0;
  for (const checkKey of ranChecks) {
    const found = findings.filter((f) => f.checkKey === checkKey).map((f) => f.recordKey);
    const rows = await db
      .update(stockCheckFindings)
      .set({ status: 'resolved', resolvedAt: now, updatedAt: now })
      .where(
        and(
          eq(stockCheckFindings.checkKey, checkKey),
          inArray(stockCheckFindings.status, ['open', 'dismissed']),
          ...(found.length ? [notInArray(stockCheckFindings.recordKey, found)] : []),
        ),
      )
      .returning({ id: stockCheckFindings.id });
    resolved += rows.length;
  }

  return { created, resolved };
};

export default syncStockCheckFindings;
