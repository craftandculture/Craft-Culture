import { TRPCError } from '@trpc/server';
import { and, desc, eq, gt, inArray } from 'drizzle-orm';
import { z } from 'zod';

import db from '@/database/client';
import { distributorWarehouseUpdates } from '@/database/schema';
import { staffAdminProcedure } from '@/lib/trpc/procedures';
import logger from '@/utils/logger';

import sendPartnerSummaries from '../data/sendPartnerSummaries';

/**
 * Send a partner the end-of-day summary that went to Kevin's shadow inbox
 *
 * The summary went live at 19:00 UAE on 19 Dec 2026, after that day's 17:00
 * send, so Cru Wine's first summary (12 packed orders) reached only Kevin.
 * This sends the latest shadowed summary to the partner's people as it stood
 * then, once: a second call, or one after a live summary, is refused.
 *
 * @example
 *   await trpc.privateClientOrders.adminSendPartnerSummaryNow.mutate({ partnerId });
 */
const adminSendPartnerSummaryNow = staffAdminProcedure
  .input(z.object({ partnerId: z.string().uuid() }))
  .mutation(async ({ ctx, input }) => {
    const [shadow] = await db
      .select({ id: distributorWarehouseUpdates.id, createdAt: distributorWarehouseUpdates.createdAt })
      .from(distributorWarehouseUpdates)
      .where(
        and(
          eq(distributorWarehouseUpdates.partnerId, input.partnerId),
          eq(distributorWarehouseUpdates.kind, 'partner_summary'),
          eq(distributorWarehouseUpdates.status, 'shadowed'),
        ),
      )
      .orderBy(desc(distributorWarehouseUpdates.createdAt))
      .limit(1);

    if (!shadow) {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'No shadow summary to send for this partner' });
    }

    const [later] = await db
      .select({ id: distributorWarehouseUpdates.id })
      .from(distributorWarehouseUpdates)
      .where(
        and(
          eq(distributorWarehouseUpdates.partnerId, input.partnerId),
          eq(distributorWarehouseUpdates.kind, 'partner_summary'),
          inArray(distributorWarehouseUpdates.status, ['sent', 'sending']),
          gt(distributorWarehouseUpdates.createdAt, shadow.createdAt),
        ),
      )
      .limit(1);

    if (later) {
      throw new TRPCError({ code: 'CONFLICT', message: 'A live summary has gone since; nothing to resend' });
    }

    const result = await sendPartnerSummaries(shadow.createdAt, {
      resend: { partnerId: input.partnerId, dedupeKey: `partner-summary-resend:${shadow.id}` },
    });

    logger.info('Partner summary resent from shadow', { partnerId: input.partnerId, shadowId: shadow.id, result, by: ctx.user.email });
    return result;
  });

export default adminSendPartnerSummaryNow;
