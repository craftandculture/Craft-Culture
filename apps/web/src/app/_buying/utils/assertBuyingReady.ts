import { TRPCError } from '@trpc/server';

import tableReady from '@/app/_distribution/utils/tableReady';

/**
 * Stop before touching the buying tables when the migration has not run
 *
 * @throws TRPCError PRECONDITION_FAILED when the tables are missing
 */
const assertBuyingReady = async () => {
  if (!(await tableReady('buy_events'))) {
    throw new TRPCError({
      code: 'PRECONDITION_FAILED',
      message: 'Buying is not set up on this database yet. It will be after the next deploy.',
    });
  }
};

export default assertBuyingReady;
