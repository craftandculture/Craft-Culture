import { TRPCError } from '@trpc/server';
import { and, eq, inArray, sql } from 'drizzle-orm';

import db from '@/database/client';
import { wmsStock } from '@/database/schema';

import getClaimedBottles from './getClaimedBottles';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Serialise a member's claims on their own bottles for the rest of a
 * transaction
 *
 * Offers for sale, delivery requests and amendments each check what is still
 * free before writing. Two of them sent at the same moment would both pass that
 * check and commit the same bottles twice, so each takes this lock first and
 * checks again behind it. The lock is released when the transaction ends.
 *
 * @param tx - The transaction that will write the claim
 * @param partnerId - The member (stock owner) making the claim
 */
export const lockMemberClaims = async (tx: Tx, partnerId: string) => {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext(${`cellar-claims:${partnerId}`}))`,
  );
};

/**
 * Lock the member's claims, then confirm a delivery request's lines are still
 * free
 *
 * Free means the bottles held less whatever other offers and deliveries claim,
 * the request itself left out. Claims are read from committed data, which is
 * current because every writer holds the same lock.
 *
 * @param tx - The transaction that will write the request
 * @param partnerId - The member who owns the wine
 * @param requestId - The request being written, left out of its own count
 * @param lines - Stock rows and bottles the request will hold
 */
const assertReleaseLinesFree = async (
  tx: Tx,
  partnerId: string,
  requestId: string | undefined,
  lines: { stockId: string; bottles: number }[],
) => {
  await lockMemberClaims(tx, partnerId);

  const stockIds = [...new Set(lines.map((line) => line.stockId))];

  if (stockIds.length === 0) return;

  const held = await tx
    .select({
      id: wmsStock.id,
      productName: wmsStock.productName,
      caseConfig: wmsStock.caseConfig,
      quantityCases: wmsStock.quantityCases,
      openBottles: wmsStock.openBottles,
    })
    .from(wmsStock)
    .where(
      and(inArray(wmsStock.id, stockIds), eq(wmsStock.ownerId, partnerId)),
    );

  const heldById = new Map(held.map((row) => [row.id, row]));

  const claimed = await getClaimedBottles(stockIds, {
    exceptRequestId: requestId,
  });

  const wanted = new Map<string, number>();
  for (const line of lines) {
    wanted.set(line.stockId, (wanted.get(line.stockId) ?? 0) + line.bottles);
  }

  for (const [stockId, bottles] of wanted) {
    const stock = heldById.get(stockId);

    if (!stock) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'One of those wines is not held in your cellar.',
      });
    }

    const free =
      stock.quantityCases * (stock.caseConfig ?? 1) +
      (stock.openBottles ?? 0) -
      (claimed.get(stockId) ?? 0);

    if (bottles > free) {
      throw new TRPCError({
        code: 'CONFLICT',
        message: `${Math.max(free, 0)} ${free === 1 ? 'bottle' : 'bottles'} of ${stock.productName} ${free === 1 ? 'is' : 'are'} free to deliver. The rest has just been offered for sale or put on another delivery.`,
      });
    }
  }
};

export default assertReleaseLinesFree;
