import { createTRPCRouter } from '@/lib/trpc/trpc';

import addItem from './controller/addItem';
import getBoard from './controller/getBoard';
import logAction from './controller/logAction';
import refresh from './controller/refresh';
import settleItem from './controller/settleItem';

const paymentsRouter = createTRPCRouter({
  getBoard,
  logAction,
  addItem,
  settleItem,
  refresh,
});

export default paymentsRouter;
