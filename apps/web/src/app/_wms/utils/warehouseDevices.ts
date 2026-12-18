import { createHash, randomBytes } from 'node:crypto';

import tableReady from '@/app/_distribution/utils/tableReady';
import { client } from '@/database/client';
import { WMS_DEVICE_TOKEN_PREFIX } from '@/lib/wms/deviceTokenCookie';
import serverConfig from '@/server.config';
import matchesSecret from '@/utils/matchesSecret';

/**
 * Per-scanner tokens
 *
 * Every scanner that signs in (with the PIN, or with the old shared
 * WMS_DEVICE_TOKEN) is given a token of its own. Only a hash of it is stored.
 * The sessions it opens are recorded against it, so switching one scanner off
 * ends that scanner's sessions and leaves the others signed in.
 *
 * Every read checks the tables exist first: the migration runs after the build
 * and can fail quietly, and then sign-in falls back to the shared token.
 */

export interface WarehouseDevice {
  id: string;
  name: string;
  signedInWith: string;
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string;
  revokedAt: string | null;
  revokedBy: string | null;
}

const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

/** Whether the device tables have been created */
export const devicesReady = async () =>
  (await tableReady('wms_devices')) &&
  (await tableReady('wms_device_sessions'));

/**
 * Whether a token is the old shared WMS_DEVICE_TOKEN
 *
 * @param token - As presented
 */
export const isSharedDeviceToken = (token: string | null | undefined) => {
  const expected = serverConfig.wmsDeviceToken?.trim();
  const given = token?.trim();
  return Boolean(expected && given && matchesSecret(given, expected));
};

/**
 * The scanner a per-scanner token belongs to, if it has not been switched off
 *
 * Also notes when the scanner was last seen (at most every ten minutes).
 *
 * @param token - As presented
 * @returns The scanner's id, or null
 */
export const findActiveDevice = async (token: string | null | undefined) => {
  const given = token?.trim();
  if (!given?.startsWith(WMS_DEVICE_TOKEN_PREFIX)) return null;
  if (!(await devicesReady())) return null;

  const [row] = await client<{ id: string }[]>`
    SELECT "id" FROM "wms_devices"
    WHERE "token_hash" = ${hashToken(given)} AND "revoked_at" IS NULL
    LIMIT 1
  `;
  if (!row) return null;

  await client`
    UPDATE "wms_devices" SET "last_seen_at" = now()
    WHERE "id" = ${row.id} AND "last_seen_at" < now() - interval '10 minutes'
  `;
  return row.id;
};

/**
 * Whether a presented token may use the scanner-only endpoints (labels, print)
 *
 * @param token - From the device header or cookie
 */
export const isValidDeviceCredential = async (
  token: string | null | undefined,
) => isSharedDeviceToken(token) || (await findActiveDevice(token)) !== null;

/**
 * Give a scanner its own token
 *
 * @param options.signedInWith - 'PIN' or 'shared token'
 * @param options.userAgent - The scanner's browser, to help staff tell them
 *   apart
 * @returns The new scanner's id and token (the token is shown nowhere and only
 *   set as its cookie), or null if the tables are not there yet
 */
export const issueDevice = async ({
  signedInWith,
  userAgent,
}: {
  signedInWith: 'PIN' | 'shared token';
  userAgent: string | null;
}) => {
  if (!(await devicesReady())) return null;

  const token = `${WMS_DEVICE_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
  const [row] = await client<{ id: string }[]>`
    INSERT INTO "wms_devices" ("name", "token_hash", "signed_in_with", "user_agent")
    SELECT 'Scanner ' || (count(*) + 1), ${hashToken(token)}, ${signedInWith}, ${userAgent?.slice(0, 300) ?? null}
    FROM "wms_devices"
    RETURNING "id"
  `;
  if (!row) return null;
  return { id: row.id, token };
};

/**
 * Record a session as opened by a scanner, so switching it off ends the session
 *
 * @param deviceId - The scanner
 * @param sessionId - The Better Auth session it was given
 */
export const linkDeviceSession = async (
  deviceId: string,
  sessionId: string,
) => {
  await client`
    INSERT INTO "wms_device_sessions" ("session_id", "device_id")
    VALUES (${sessionId}, ${deviceId})
    ON CONFLICT ("session_id") DO NOTHING
  `;
};

/** Every scanner, in use first, then those switched off */
export const listDevices = async (): Promise<WarehouseDevice[]> => {
  if (!(await devicesReady())) return [];
  return client<WarehouseDevice[]>`
    SELECT
      "id", "name", "signed_in_with" AS "signedInWith", "user_agent" AS "userAgent",
      "created_at"::text AS "createdAt", "last_seen_at"::text AS "lastSeenAt",
      "revoked_at"::text AS "revokedAt", "revoked_by" AS "revokedBy"
    FROM "wms_devices"
    ORDER BY ("revoked_at" IS NOT NULL), "last_seen_at" DESC
  `;
};

/**
 * Switch a scanner off: its token stops working and its sessions end now
 *
 * @param deviceId - The scanner
 * @param by - Who switched it off
 * @returns How many sessions were ended
 */
export const revokeDevice = async (deviceId: string, by: string) =>
  client.begin(async (tx) => {
    await tx`
      UPDATE "wms_devices" SET "revoked_at" = now(), "revoked_by" = ${by}
      WHERE "id" = ${deviceId} AND "revoked_at" IS NULL
    `;
    const ended = await tx`
      DELETE FROM "sessions"
      WHERE "id" IN (SELECT "session_id" FROM "wms_device_sessions" WHERE "device_id" = ${deviceId})
    `;
    return ended.count;
  });

/**
 * Rename a scanner, e.g. "Goods-in TC27"
 *
 * @param deviceId - The scanner
 * @param name - Up to 60 characters
 */
export const renameDevice = async (deviceId: string, name: string) => {
  await client`UPDATE "wms_devices" SET "name" = ${name.slice(0, 60)} WHERE "id" = ${deviceId}`;
};
