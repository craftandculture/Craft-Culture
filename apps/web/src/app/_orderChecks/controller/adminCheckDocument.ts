import { z } from 'zod';

import { adminProcedure } from '@/lib/trpc/procedures';

import checkDocument from '../data/checkDocument';
import fetchCheckDocument from '../data/fetchCheckDocument';
import loadCheckContext from '../data/loadCheckContext';

/**
 * Check one sales order, invoice or PCO before it goes to the client
 *
 * @example
 *   await trpcClient.orderChecks.check.query({ number: 'SO-00140' });
 */
const adminCheckDocument = adminProcedure
  .input(z.object({ number: z.string().trim().min(2).max(40) }))
  .query(async ({ input }) => {
    const [doc, context] = await Promise.all([fetchCheckDocument(input.number), loadCheckContext()]);

    const result = await checkDocument(doc, context);

    return { document: { ...doc, lines: undefined }, ...result };
  });

export default adminCheckDocument;
