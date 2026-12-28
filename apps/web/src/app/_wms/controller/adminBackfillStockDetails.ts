import { z } from 'zod';

import { wmsOperatorProcedure } from '@/lib/trpc/procedures';

import backfillStockDetails from '../data/backfillStockDetails';

/**
 * Write back the details a repacked stock row never inherited (producer from
 * the LWIN record, re-export BOE from the shipment)
 *
 * Additive and idempotent; see `backfillStockDetails` for the rules.
 *
 * @example
 *   await trpcClient.wms.admin.stock.backfillDetails.mutate({ dryRun: true });
 */
const adminBackfillStockDetails = wmsOperatorProcedure
  .input(z.object({ dryRun: z.boolean().default(true) }))
  .mutation(({ input }) => backfillStockDetails({ dryRun: input.dryRun }));

export default adminBackfillStockDetails;
