import { sql } from 'drizzle-orm';

import db from '@/database/client';
import logger from '@/utils/logger';

/**
 * Read the Zoho access token another server instance already refreshed
 *
 * Every Vercel function instance used to hold its own token, so each cold
 * start (25 crons plus staff traffic) asked Zoho for a new one. Zoho limits
 * both refreshes and the live tokens per refresh token, and a revoked token
 * (code 57) has already been seen. Sharing one token in Postgres keeps both
 * counts down.
 *
 * Fails open: a missing table or failed read returns null and the caller
 * refreshes as before.
 *
 * @example
 *   const shared = await getSharedZohoToken();
 *   if (shared) useToken(shared.accessToken);
 *
 * @returns The stored token and its expiry (ms since epoch), or null
 */
const getSharedZohoToken = async () => {
  try {
    const [row] = await db.execute<{ access_token: string; expires_at: string | Date }>(sql`
      SELECT "access_token", "expires_at" FROM "zoho_token_cache" WHERE "id" = 'books' LIMIT 1
    `);
    if (!row) return null;

    const expiresAt = new Date(row.expires_at).getTime();
    if (!row.access_token || Number.isNaN(expiresAt)) return null;

    return { accessToken: row.access_token, expiresAt };
  } catch (error) {
    logger.warn('Shared Zoho token not read', {
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
};

export default getSharedZohoToken;
