import { z } from 'zod';

import { staffAdminProcedure } from '@/lib/trpc/procedures';

import getMarginsReport from '../data/getMarginsReport';

/**
 * Margin per invoice, customer and month, and stock age per owner
 *
 * Staff admins only: it shows landed cost and every customer's margin.
 *
 * @example
 *   const report = await trpcClient.margins.getReport.query({ months: 6 });
 */
const getReport = staffAdminProcedure
  .input(z.object({ months: z.number().int().min(1).max(24).default(6) }))
  .query(async ({ input }) => getMarginsReport(input.months));

export default getReport;
