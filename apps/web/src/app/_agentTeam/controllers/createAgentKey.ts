import { TRPCError } from '@trpc/server';

import getCraftCulturePartnerId from '@/app/_privateClientOrders/utils/getCraftCulturePartnerId';
import db from '@/database/client';
import { partnerApiKeys } from '@/database/schema';
import generateApiKey from '@/lib/apiKeys/generateApiKey';
import { staffAdminProcedure } from '@/lib/trpc/procedures';

import { AGENT_KEY_NAME, AGENT_KEY_PERMISSIONS } from '../constants/agentTeam';

/**
 * Make a key for the agent team's Claude routines
 *
 * Issued to C&C's own partner record with the agent permissions, never to a
 * partner. The full key is returned this once and only its hash is stored:
 * paste it into the routines' environment as CC_AGENT_KEY and it cannot be
 * shown again.
 *
 * @example
 *   const { key } = await trpcClient.agentTeam.createKey.mutate();
 */
const createAgentKey = staffAdminProcedure.mutation(async () => {
  const craftCultureId = await getCraftCulturePartnerId();

  if (!craftCultureId) {
    throw new TRPCError({ code: 'PRECONDITION_FAILED', message: 'No active Craft & Culture partner record' });
  }

  const { key, keyHash, keyPrefix } = generateApiKey();

  const [created] = await db
    .insert(partnerApiKeys)
    .values({
      partnerId: craftCultureId,
      name: AGENT_KEY_NAME,
      keyPrefix,
      keyHash,
      permissions: AGENT_KEY_PERMISSIONS,
    })
    .returning({ id: partnerApiKeys.id, keyPrefix: partnerApiKeys.keyPrefix });

  return { ...created!, key };
});

export default createAgentKey;
