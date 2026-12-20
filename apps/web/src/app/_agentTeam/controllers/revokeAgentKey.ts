import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import getCraftCulturePartnerId from '@/app/_privateClientOrders/utils/getCraftCulturePartnerId';
import db from '@/database/client';
import { partnerApiKeys } from '@/database/schema';
import { staffAdminProcedure } from '@/lib/trpc/procedures';

import { AGENT_READ_PERMISSION } from '../constants/agentTeam';

/**
 * Revoke an agent key at once; the routines using it stop on their next call
 *
 * Only an agent key on C&C's own record can be revoked here, so this screen
 * can never switch off a partner's key.
 *
 * @example
 *   await trpcClient.agentTeam.revokeKey.mutate({ id });
 */
const revokeAgentKey = staffAdminProcedure
  .input(z.object({ id: z.string().uuid() }))
  .mutation(async ({ input, ctx }) => {
    const craftCultureId = await getCraftCulturePartnerId();
    if (!craftCultureId) return { revoked: false };

    const rows = await db
      .update(partnerApiKeys)
      .set({ isRevoked: true, revokedAt: new Date(), revokedBy: ctx.user.id })
      .where(
        and(
          eq(partnerApiKeys.id, input.id),
          eq(partnerApiKeys.partnerId, craftCultureId),
          sql`${partnerApiKeys.permissions} @> ${JSON.stringify([AGENT_READ_PERMISSION])}::jsonb`,
        ),
      )
      .returning({ id: partnerApiKeys.id });

    return { revoked: rows.length > 0 };
  });

export default revokeAgentKey;
