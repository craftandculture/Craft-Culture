import { sql } from 'drizzle-orm';

import db from '@/database/client';
import logger from '@/utils/logger';

/**
 * Drop the shared Zoho access token after Zoho refused it (401)
 *
 * Only removes the row while it still holds the refused token, so a newer
 * token another instance has just stored is kept. Fails open.
 *
 * @example
 *   await forgetSharedZohoToken(refusedToken);
 *
 * @param accessToken - The token Zoho refused
 */
const forgetSharedZohoToken = async (accessToken: string) => {
  try {
    await db.execute(sql`
      DELETE FROM "zoho_token_cache" WHERE "id" = 'books' AND "access_token" = ${accessToken}
    `);
  } catch (error) {
    logger.warn('Shared Zoho token not cleared', {
      error: error instanceof Error ? error.message : String(error),
    });
  }
};

export default forgetSharedZohoToken;
