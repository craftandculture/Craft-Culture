import { sql } from 'drizzle-orm';

import db from '@/database/client';
import postSlackWebhook from '@/lib/slack/postSlackWebhook';
import logger from '@/utils/logger';

/** Zoho Books allows this many API calls per organisation per day */
export const ZOHO_DAILY_CALL_CAP = 12_500;

/** One Slack warning a day once the count passes this share of the cap */
const ALERT_SHARE = 0.8;

/**
 * Where the warning goes: #payments-log, the internal channel already fed by
 * the Zoho payments cron, so the people who watch Zoho see it.
 */
const ALERT_WEBHOOK_ENV = 'SLACK_PAYMENTS_LOG_WEBHOOK_URL';

/**
 * Count one Zoho Books API call against today's total (UTC day)
 *
 * The cap ran out on 28 Nov and 1 Dec 2026 with nothing warning beforehand;
 * order-desk work simply started failing. This keeps a running count per day
 * in `zoho_api_usage` (one atomic upsert per call) and posts one Slack warning
 * the first time a day passes 80% of the cap.
 *
 * Fails open: if the table is missing (migration not run) or the write fails,
 * the Zoho call goes ahead uncounted. Metering must never stop the work.
 *
 * @example
 *   await countZohoCall('/invoices?page=1');
 *
 * @param endpoint - The endpoint called, for the warning message
 * @returns Today's count, or null when it could not be recorded
 */
const countZohoCall = async (endpoint: string) => {
  try {
    const [row] = await db.execute<{ calls: number }>(sql`
      INSERT INTO "zoho_api_usage" ("day", "calls")
      VALUES ((now() AT TIME ZONE 'utc')::date, 1)
      ON CONFLICT ("day") DO UPDATE SET "calls" = "zoho_api_usage"."calls" + 1
      RETURNING "calls"
    `);
    const calls = Number(row?.calls ?? 0);

    if (calls >= ZOHO_DAILY_CALL_CAP * ALERT_SHARE) {
      // Claim the day's single warning; only one caller gets the row back
      const claimed = await db.execute<{ calls: number }>(sql`
        UPDATE "zoho_api_usage" SET "alerted_at" = now()
        WHERE "day" = (now() AT TIME ZONE 'utc')::date AND "alerted_at" IS NULL
        RETURNING "calls"
      `);

      if (claimed.length > 0) {
        try {
          await postSlackWebhook(ALERT_WEBHOOK_ENV, {
            text:
              `:warning: Zoho API usage today has reached ${calls.toLocaleString('en-GB')} of ` +
              `${ZOHO_DAILY_CALL_CAP.toLocaleString('en-GB')} calls (80%). ` +
              `Above the cap, Zoho refuses every call until midnight UTC, including order-desk work. ` +
              `Latest call: ${endpoint.split('?')[0]}`,
          });
        } catch (error) {
          logger.error('Zoho usage warning not posted to Slack', { error, calls });
        }
      }
    }

    return calls;
  } catch (error) {
    logger.warn('Zoho call not counted', {
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
};

export default countZohoCall;
