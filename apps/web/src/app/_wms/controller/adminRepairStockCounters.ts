import { z } from 'zod';

import { staffAdminProcedure } from '@/lib/trpc/procedures';

import findStockCounterDrift from '../data/findStockCounterDrift';
import repairStockCounters from '../data/repairStockCounters';

/**
 * Put each stock row's reserved and available counts back in line with the
 * holds that actually exist
 *
 * Available is what the price lists and order desk offer, so it must never
 * exceed what is on the shelf less what active holds promise. A hold given back
 * twice (two Zoho syncs of one order at once, 4 Nov 2026) left 39 rows offering
 * a case already picked, Mouton 2010 12x75cl among them, with reserved at -1.
 *
 * Counts only: the shelf quantity is the truth and is not touched, and no hold
 * is created or released. A row whose holds promise more than the shelf holds
 * is reported, not changed, since that needs a person to decide which order
 * goes short.
 *
 * Preview first (`dryRun`), then save.
 *
 * @example
 *   await trpcClient.wms.admin.stock.repairCounters.mutate({ dryRun: true });
 */
const adminRepairStockCounters = staffAdminProcedure
  .input(z.object({ dryRun: z.boolean().default(true) }))
  .mutation(async ({ input }) => {
    const rows = await findStockCounterDrift();

    if (!input.dryRun && rows.length > 0) await repairStockCounters();

    return {
      dryRun: input.dryRun,
      changed: rows.length,
      overstated: rows.filter((r) => r.availableBefore > r.availableAfter).length,
      overHeld: rows.filter((r) => r.overHeld).length,
      rows,
    };
  });

export default adminRepairStockCounters;
