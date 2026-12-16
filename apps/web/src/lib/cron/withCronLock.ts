import { client } from '@/database/client';
import logger from '@/utils/logger';

export type CronLockOutcome<T> = { locked: true } | { locked: false; result: T };

/*
  The longest a holder transaction may sit idle before Postgres ends it. Every
  cron route runs for at most 300s (maxDuration), so a lock still held after
  this belongs to a function that was killed without closing its connection.
*/
const IDLE_LIMIT = '10min';

/**
 * Run a cron's work only if no other run of the same cron is in progress
 *
 * Why a transaction-scoped lock held open, not a session lock: DB_URL goes
 * through Neon's pooler (PgBouncer, transaction mode) with prepare:false, so
 * consecutive statements on one "session" may land on different server
 * backends. A session-level pg_advisory_lock could be taken on one backend
 * and unlocked on another (leaving it held for whoever is pooled onto that
 * backend next). pg_try_advisory_xact_lock is tied to a transaction, and the
 * pooler pins a backend to a transaction for its whole life, so the lock is
 * taken and released on the same backend.
 *
 * So one transaction is opened on its own pooled connection, takes the lock,
 * and stays open (idle, holding nothing but the lock) until the work is
 * done; then it commits, which releases the lock. The work itself runs on
 * the app's usual connections, outside that transaction, so its writes do
 * not depend on the holder. If the function is killed, the connection drops,
 * the transaction aborts and the lock goes with it; IDLE_LIMIT covers a
 * connection that is left open.
 *
 * A run that finds the lock taken does nothing and reports `locked: true`.
 *
 * @example
 *   const outcome = await withCronLock('zoho-orders', () => syncSalesOrdersFromZoho());
 *   if (outcome.locked) return NextResponse.json({ skipped: 'locked' });
 *   return NextResponse.json(outcome.result);
 *
 * @param name - The cron's name; one lock per name
 * @param run - The work, started only once the lock is held
 * @returns Whether another run held the lock, or the work's result
 */
const withCronLock = async <T>(name: string, run: () => Promise<T>): Promise<CronLockOutcome<T>> => {
  let reportLock: (acquired: boolean) => void = () => undefined;
  let failLock: (error: unknown) => void = () => undefined;
  const lockTaken = new Promise<boolean>((resolve, reject) => {
    reportLock = resolve;
    failLock = reject;
  });

  let finish: () => void = () => undefined;
  const workDone = new Promise<void>((resolve) => {
    finish = resolve;
  });

  let lockSettled = false;

  const holder = client
    .begin(async (tx) => {
      await tx.unsafe(`SET LOCAL idle_in_transaction_session_timeout = '${IDLE_LIMIT}'`);
      const [row] = await tx<{ locked: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(hashtext(${`cron:${name}`})) AS locked
      `;
      const acquired = Boolean(row?.locked);
      lockSettled = true;
      reportLock(acquired);
      if (acquired) await workDone;
    })
    .catch((error: unknown) => {
      if (!lockSettled) {
        failLock(error);
        return;
      }
      // The work already ran (or is running); only the lock's release failed
      logger.warn(`cron lock for ${name} ended early`, {
        error: error instanceof Error ? error.message : String(error),
      });
    });

  const acquired = await lockTaken;

  if (!acquired) {
    await holder;
    logger.info(`cron ${name} skipped: another run holds the lock`);
    return { locked: true };
  }

  try {
    return { locked: false, result: await run() };
  } finally {
    finish();
    await holder;
  }
};

export default withCronLock;
