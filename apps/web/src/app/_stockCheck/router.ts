import { createTRPCRouter } from '@/lib/trpc/trpc';

import dismiss from './controller/dismiss';
import getFixes from './controller/getFixes';
import getQueue from './controller/getQueue';
import getSummary from './controller/getSummary';
import runNow from './controller/runNow';
import undoFix from './controller/undoFix';

const stockCheckRouter = createTRPCRouter({
  getSummary,
  getQueue,
  dismiss,
  getFixes,
  undoFix,
  runNow,
});

export default stockCheckRouter;
