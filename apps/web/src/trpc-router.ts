import adminRouter from '@/app/_admin/router';
import agentsRouter from '@/app/_agents/router';
import agentTeamRouter from '@/app/_agentTeam/router';
import usersRouter from '@/app/_auth/router';
import buyingRouter from '@/app/_buying/router';
import cellarRouter from '@/app/_cellar/router';
import cellarSourcingRouter from '@/app/_cellarSourcing/router';
import commissionsRouter from '@/app/_commissions/router';
import consignmentRouter from '@/app/_consignment/router';
import distributionRouter from '@/app/_distribution/router';
import exportInvoicesRouter from '@/app/_exportInvoices/router';
import logisticsRouter from '@/app/_logistics/router';
import lpoRouter from '@/app/_lpo/router';
import lwinRouter from '@/app/_lwin/router';
import marginsRouter from '@/app/_margins/router';
import morningViewRouter from '@/app/_morningView/router';
import notificationsRouter from '@/app/_notifications/router';
import onboardingRouter from '@/app/_onboarding/router';
import orderChecksRouter from '@/app/_orderChecks/router';
import partnersRouter from '@/app/_partners/router';
import passkeysRouter from '@/app/_passkeys/router';
import paymentsRouter from '@/app/_payments/router';
import pricingRouter from '@/app/_pricing/router';
import pricingCalcRouter from '@/app/_pricingCalculator/router';
import privateClientContactsRouter from '@/app/_privateClientContacts/router';
import privateClientOrdersRouter from '@/app/_privateClientOrders/router';
import productUpdatesRouter from '@/app/_productUpdates/router';
import quotesRouter from '@/app/_quotes/router';
import salesQuotesRouter from '@/app/_salesQuotes/router';
import settingsRouter from '@/app/_settings/router';
import sourceRouter from '@/app/_source/router';
import stockCheckRouter from '@/app/_stockCheck/router';
import teamTasksRouter from '@/app/_teamTasks/router';
import triangulationRouter from '@/app/_triangulation/router';
import warehouseRouter from '@/app/_warehouse/router';
import wmsRouter from '@/app/_wms/router';
import zohoCodesRouter from '@/app/_zohoCodes/router';
import zohoImportRouter from '@/app/_zohoImport/router';
import zohoSalesOrdersRouter from '@/app/_zohoSalesOrders/router';

import productsRouter from './app/_products/router';
import { createTRPCRouter } from './lib/trpc/trpc';

export const appRouter = createTRPCRouter({
  admin: adminRouter,
  agents: agentsRouter,
  agentTeam: agentTeamRouter,
  buying: buyingRouter,
  commissions: commissionsRouter,
  logistics: logisticsRouter,
  lpo: lpoRouter,
  exportInvoices: exportInvoicesRouter,
  lwin: lwinRouter,
  morningView: morningViewRouter,
  orderChecks: orderChecksRouter,
  zohoCodes: zohoCodesRouter,
  users: usersRouter,
  notifications: notificationsRouter,
  onboarding: onboardingRouter,
  partners: partnersRouter,
  passkeys: passkeysRouter,
  pricing: pricingRouter,
  pricingCalc: pricingCalcRouter,
  privateClientContacts: privateClientContactsRouter,
  privateClientOrders: privateClientOrdersRouter,
  products: productsRouter,
  quotes: quotesRouter,
  salesQuotes: salesQuotesRouter,
  teamTasks: teamTasksRouter,
  payments: paymentsRouter,
  margins: marginsRouter,
  productUpdates: productUpdatesRouter,
  source: sourceRouter,
  stockCheck: stockCheckRouter,
  triangulation: triangulationRouter,
  warehouse: warehouseRouter,
  cellar: cellarRouter,
  cellarSourcing: cellarSourcingRouter,
  consignment: consignmentRouter,
  distribution: distributionRouter,
  wms: wmsRouter,
  settings: settingsRouter,
  zohoImport: zohoImportRouter,
  zohoSalesOrders: zohoSalesOrdersRouter,
});

export type AppRouter = typeof appRouter;
