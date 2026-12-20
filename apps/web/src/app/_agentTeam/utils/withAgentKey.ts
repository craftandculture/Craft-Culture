import getCraftCulturePartnerId from '@/app/_privateClientOrders/utils/getCraftCulturePartnerId';
import PartnerApiBadRequest from '@/app/api/v1/_utils/PartnerApiBadRequest';
import type { PartnerKeyContext } from '@/app/api/v1/_utils/withPartnerKey';
import withPartnerKey from '@/app/api/v1/_utils/withPartnerKey';

/**
 * Wrap an `/api/v1/agent/*` route: a partner key with the given permission,
 * issued to Craft & Culture itself
 *
 * Partner screens cannot grant `agent:*` (see GRANTABLE_PERMISSIONS), so the
 * permission check alone keeps partners out. The owner check is the second
 * lock: an agent key must belong to C&C's own record, whatever it carries.
 *
 * @example
 *   export const GET = withAgentKey('/api/v1/agent/brief-inputs', AGENT_READ_PERMISSION, () => getBriefInputs());
 *
 * @param endpoint - The path, as logged
 * @param permission - The permission the key must carry
 * @param handler - Returns the JSON body; throw PartnerApiBadRequest for a 400
 * @returns A Next.js route handler
 */
const withAgentKey = (
  endpoint: string,
  permission: string,
  handler: (context: PartnerKeyContext) => Promise<unknown>,
) =>
  withPartnerKey(endpoint, permission, async (context) => {
    const craftCultureId = await getCraftCulturePartnerId();

    if (!craftCultureId || context.partnerId !== craftCultureId) {
      throw new PartnerApiBadRequest('This key is not a Craft & Culture agent key');
    }

    return handler(context);
  });

export default withAgentKey;
