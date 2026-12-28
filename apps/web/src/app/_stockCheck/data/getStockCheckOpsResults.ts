import type { OpsCheckResult } from '@/app/_teamTasks/data/runOpsChecks';
import { client } from '@/database/client';

import stockCheckTablesReady from './stockCheckTablesReady';
import {
  STOCK_CHECKS,
  STOCK_CHECK_GROUPS,
  STOCK_EXPLORER_URL,
} from '../constants/stockCheckSettings';

/** More parts than this on one job and it is cut short (and ticks nothing off) */
const MAX_PARTS = 100;

/**
 * The stock checker's open findings as Team Tasks ops checks
 *
 * One job per check, with the group's owners: the warehouse (Laraine as
 * backup) for pack, BOE and repack; Kevin for identity and owner; Sophie for
 * price. Every bridged check is returned even when empty, so a part ticks
 * itself off when its finding resolves or is dismissed. Nothing is returned
 * until the tables exist, so no job is touched before the first run.
 *
 * @example
 *   const results = await getStockCheckOpsResults();
 *
 * @returns One ops-check result per bridged stock check
 */
const getStockCheckOpsResults = async (): Promise<OpsCheckResult[]> => {
  if (!(await stockCheckTablesReady())) return [];

  const rows = await client<
    {
      checkKey: string;
      recordKey: string;
      what: string;
      context: { productName?: string | null; locationCode?: string | null } | null;
    }[]
  >`
    SELECT check_key AS "checkKey", record_key AS "recordKey", what, context
      FROM stock_check_findings
     WHERE status = 'open'
     ORDER BY first_seen
  `;

  return Object.entries(STOCK_CHECKS)
    .filter(([, check]) => check.bridge)
    .map(([checkKey, check]) => {
      const found = rows.filter((row) => row.checkKey === checkKey);

      return {
        key: `stock-check:${checkKey}`,
        title: `Stock check: ${check.title}`,
        area: 'Warehouse' as const,
        owners: STOCK_CHECK_GROUPS[check.group].owners,
        urgent: false,
        linkUrl: `${STOCK_EXPLORER_URL}?review=1`,
        complete: found.length <= MAX_PARTS,
        findings: found.slice(0, MAX_PARTS).map((row) => {
          const name = row.context?.productName;
          const where = row.context?.locationCode;
          return {
            recordKey: row.recordKey,
            what: `${name ? `${name}${where ? ` @ ${where}` : ''}: ` : ''}${row.what}`,
            url: `${STOCK_EXPLORER_URL}?review=1`,
          };
        }),
      };
    });
};

export default getStockCheckOpsResults;
