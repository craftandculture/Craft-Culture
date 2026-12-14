import { createTRPCRouter } from '@/lib/trpc/trpc';

import addToShipment from './controller/addToShipment';
import createPurchase from './controller/createPurchase';
import createZohoBill from './controller/createZohoBill';
import getBoard from './controller/getBoard';
import getOrderCoverage from './controller/getOrderCoverage';
import getPurchase from './controller/getPurchase';
import getSalesOrderCoverage from './controller/getSalesOrderCoverage';
import getShipmentInstructions from './controller/getShipmentInstructions';
import markMoveDone from './controller/markMoveDone';
import setLineAllocations from './controller/setLineAllocations';
import setLineProgress from './controller/setLineProgress';
import suggestFromNote from './controller/suggestFromNote';
import updatePurchase from './controller/updatePurchase';

const buyingRouter = createTRPCRouter({
  getBoard,
  getPurchase,
  getOrderCoverage,
  getSalesOrderCoverage,
  getShipmentInstructions,
  createPurchase,
  updatePurchase,
  suggestFromNote,
  setLineAllocations,
  setLineProgress,
  addToShipment,
  createZohoBill,
  markMoveDone,
});

export default buyingRouter;
