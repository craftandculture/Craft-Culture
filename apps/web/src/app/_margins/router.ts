import { createTRPCRouter } from '@/lib/trpc/trpc';

import getReport from './controller/getReport';

const marginsRouter = createTRPCRouter({
  getReport,
});

export default marginsRouter;
