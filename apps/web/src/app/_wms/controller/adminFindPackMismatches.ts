import { adminProcedure } from '@/lib/trpc/procedures';

import findPackMismatches from '../data/findPackMismatches';

/**
 * Stock whose pack disagrees with its own LWIN
 *
 * The list behind Stock Explorer's Pack mismatches panel. The query and the
 * rule live in `findPackMismatches` so the nightly stock checker reads the
 * same answer.
 */
const adminFindPackMismatches = adminProcedure.query(() => findPackMismatches());

export default adminFindPackMismatches;
