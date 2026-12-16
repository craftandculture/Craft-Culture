import { sql } from 'drizzle-orm';

import db from '@/database/client';
import logger from '@/utils/logger';

/**
 * Store a freshly refreshed Zoho access token for every server instance
 *
 * Fails open: a failed write is logged and the token is still used by the
 * instance that refreshed it.
 *
 * @example
 *   await saveSharedZohoToken({ accessToken, expiresAt: Date.now() + 3600_000 });
 *
 * @param token - The access token and its expiry (ms since epoch)
 */
const saveSharedZohoToken = async (token: { accessToken: string; expiresAt: number }) => {
  try {
    await db.execute(sql`
      INSERT INTO "zoho_token_cache" ("id", "access_token", "expires_at", "updated_at")
      VALUES ('books', ${token.accessToken}, ${new Date(token.expiresAt).toISOString()}::timestamptz, now())
      ON CONFLICT ("id") DO UPDATE SET
        "access_token" = EXCLUDED."access_token",
        "expires_at" = EXCLUDED."expires_at",
        "updated_at" = now()
    `);
  } catch (error) {
    logger.warn('Shared Zoho token not saved', {
      error: error instanceof Error ? error.message : String(error),
    });
  }
};

export default saveSharedZohoToken;
