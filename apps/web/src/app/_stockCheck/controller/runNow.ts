import { staffAdminProcedure } from '@/lib/trpc/procedures';

import runStockCheck from '../data/runStockCheck';

/**
 * Run the stock checker now, as the nightly run does but without the Slack
 * post. Shadow mode and the cap apply exactly as at night.
 *
 * @example
 *   await trpcClient.stockCheck.runNow.mutate();
 */
const runNow = staffAdminProcedure.mutation(() => runStockCheck({ postToSlack: false }));

export default runNow;
