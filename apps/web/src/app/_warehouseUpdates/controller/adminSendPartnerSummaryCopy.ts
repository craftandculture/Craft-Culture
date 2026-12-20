import { TRPCError } from '@trpc/server';
import { and, desc, eq, like } from 'drizzle-orm';
import { z } from 'zod';

import db from '@/database/client';
import { distributorWarehouseUpdates } from '@/database/schema';
import { staffAdminProcedure } from '@/lib/trpc/procedures';
import logger from '@/utils/logger';

import sendPartnerSummaries from '../data/sendPartnerSummaries';

/**
 * Send Kevin a copy of the summary a partner was last sent from the shadow inbox
 *
 * The email itself lives only in Loops, so the copy is rebuilt from the same
 * moves, cut off at the moment the partner's was sent, and goes to the shadow
 * inbox only. It is logged as info, so it never counts as a partner summary.
 *
 * @example
 *   await trpc.privateClientOrders.adminSendPartnerSummaryCopy.mutate({ partnerId });
 */
const adminSendPartnerSummaryCopy = staffAdminProcedure
  .input(z.object({ partnerId: z.string().uuid() }))
  .mutation(async ({ ctx, input }) => {
    const [resent] = await db
      .select({
        id: distributorWarehouseUpdates.id,
        dedupeKey: distributorWarehouseUpdates.dedupeKey,
        createdAt: distributorWarehouseUpdates.createdAt,
        sentTo: distributorWarehouseUpdates.sentTo,
        data: distributorWarehouseUpdates.data,
      })
      .from(distributorWarehouseUpdates)
      .where(
        and(
          eq(distributorWarehouseUpdates.partnerId, input.partnerId),
          eq(distributorWarehouseUpdates.status, 'sent'),
          like(distributorWarehouseUpdates.dedupeKey, 'partner-summary-resend:%'),
        ),
      )
      .orderBy(desc(distributorWarehouseUpdates.createdAt))
      .limit(1);

    if (!resent) {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'No summary resent to this partner' });
    }

    const shadowId = resent.dedupeKey.replace('partner-summary-resend:', '');
    const [shadow] = await db
      .select({ createdAt: distributorWarehouseUpdates.createdAt })
      .from(distributorWarehouseUpdates)
      .where(eq(distributorWarehouseUpdates.id, shadowId))
      .limit(1);

    if (!shadow) {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'The shadow summary it replaced is gone' });
    }

    const result = await sendPartnerSummaries(shadow.createdAt, {
      resend: {
        partnerId: input.partnerId,
        dedupeKey: `partner-summary-copy:${resent.id}:${Date.now()}`,
        copy: true,
        until: resent.createdAt,
      },
    });

    logger.info('Partner summary copy sent to the shadow inbox', { partnerId: input.partnerId, resentId: resent.id, by: ctx.user.email });
    return { result, sentTo: resent.sentTo, sentAt: resent.createdAt, orders: resent.data.orders };
  });

export default adminSendPartnerSummaryCopy;
