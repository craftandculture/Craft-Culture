import { and, desc, eq, sql } from 'drizzle-orm';

import getCraftCulturePartnerId from '@/app/_privateClientOrders/utils/getCraftCulturePartnerId';
import db from '@/database/client';
import { partnerApiKeys } from '@/database/schema';
import { staffAdminProcedure } from '@/lib/trpc/procedures';

import { AGENT_READ_PERMISSION } from '../constants/agentTeam';

/**
 * The agent keys issued, newest first: prefix, when made and last used, and
 * whether revoked. Never the key itself, which is not stored.
 *
 * @example
 *   const keys = await trpcClient.agentTeam.getKeys.query();
 */
const getAgentKeys = staffAdminProcedure.query(async () => {
  const craftCultureId = await getCraftCulturePartnerId();
  if (!craftCultureId) return [];

  return db
    .select({
      id: partnerApiKeys.id,
      keyPrefix: partnerApiKeys.keyPrefix,
      createdAt: partnerApiKeys.createdAt,
      lastUsedAt: partnerApiKeys.lastUsedAt,
      isRevoked: partnerApiKeys.isRevoked,
    })
    .from(partnerApiKeys)
    .where(
      and(
        eq(partnerApiKeys.partnerId, craftCultureId),
        sql`${partnerApiKeys.permissions} @> ${JSON.stringify([AGENT_READ_PERMISSION])}::jsonb`,
      ),
    )
    .orderBy(desc(partnerApiKeys.createdAt));
});

export default getAgentKeys;
