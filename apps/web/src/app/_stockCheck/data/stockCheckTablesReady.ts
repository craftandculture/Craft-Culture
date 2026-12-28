import { client } from '@/database/client';

let ready: boolean | null = null;

/**
 * Whether the stock checker's tables exist yet
 *
 * migrate.mjs runs after the build and can quietly not run, so the first
 * deploy of new tables must not assume them: Stock Explorer shows no card
 * rather than failing. Cached once true; rechecked while false so it comes
 * good without a restart.
 *
 * @example
 *   if (!(await stockCheckTablesReady())) return { ready: false };
 *
 * @returns True when both stock_check_findings and stock_check_fixes exist
 */
const stockCheckTablesReady = async () => {
  if (ready) return true;
  const [row] = await client<{ present: boolean }[]>`
    SELECT to_regclass('public.stock_check_findings') IS NOT NULL
       AND to_regclass('public.stock_check_fixes') IS NOT NULL AS present
  `;
  ready = Boolean(row?.present);
  return ready;
};

export default stockCheckTablesReady;
