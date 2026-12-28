import type { inferRouterOutputs } from '@trpc/server';

import type { AppRouter } from '@/trpc-router';

/** One open finding as the review stepper receives it */
export type StockCheckQueueItem = inferRouterOutputs<AppRouter>['stockCheck']['getQueue'][number];

/** One line of the Fixed overnight sheet */
export type StockCheckFixLine = inferRouterOutputs<AppRouter>['stockCheck']['getFixes'][number];
