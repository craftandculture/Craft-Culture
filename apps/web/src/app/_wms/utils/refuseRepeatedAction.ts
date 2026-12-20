import { TRPCError } from '@trpc/server';
import { like, sql } from 'drizzle-orm';

import type db from '@/database/client';
import { wmsStockMovements } from '@/database/schema';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Refuse a scanner action that has already been recorded
 *
 * On flaky Wi-Fi a move can succeed while its reply is lost: the operator sees
 * an error, taps Confirm again, and the cases move twice. The screen sends one
 * key per attempt (kept until it succeeds) and the first movement of the
 * action stores it as `<key>:0`, `<key>:1`… Called inside the action's
 * transaction, before it changes anything; the advisory lock makes a second
 * request with the same key wait for the first and then see what it booked.
 *
 * @example
 *   await refuseRepeatedAction(tx, input.idempotencyKey);
 *   // …then insert movements with idempotencyKey: key ? `${key}:0` : null
 *
 * @param key - The attempt's key, or nothing for callers that send none
 */
const refuseRepeatedAction = async (tx: Tx, key: string | null | undefined) => {
  if (!key) return;
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${key}))`);
  const [done] = await tx
    .select({ movementNumber: wmsStockMovements.movementNumber })
    .from(wmsStockMovements)
    .where(like(wmsStockMovements.idempotencyKey, `${key}:%`))
    .limit(1);
  if (done) {
    throw new TRPCError({
      code: 'CONFLICT',
      message: `Already done: this was recorded as ${done.movementNumber}. Nothing more was moved.`,
    });
  }
};

export default refuseRepeatedAction;
