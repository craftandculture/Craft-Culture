import { z } from 'zod';

import { wmsOperatorProcedure } from '@/lib/trpc/procedures';

import resyncPickList from '../utils/resyncPickList';

/**
 * Re-sync a pick list to its Zoho sales order (the Re-sync button)
 *
 * @see resyncPickList
 */
const adminResyncPickList = wmsOperatorProcedure
  .input(z.object({ pickListId: z.string().uuid() }))
  .mutation(async ({ input }) => resyncPickList({ pickListId: input.pickListId }));

export default adminResyncPickList;
