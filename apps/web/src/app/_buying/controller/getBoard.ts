import tableReady from '@/app/_distribution/utils/tableReady';
import { client } from '@/database/client';
import { adminProcedure } from '@/lib/trpc/procedures';

import getDistributors from '../data/getDistributors';
import getOpenDemand from '../data/getOpenDemand';
import loadPurchases from '../data/loadPurchases';

/**
 * The Buying page: every open purchase, what needs a decision, and what is
 * still waiting to be bought
 *
 * Landed purchases older than 30 days drop off; they stay reachable by link.
 */
const getBoard = adminProcedure.query(async () => {
  if (!(await tableReady('buy_events'))) {
    return { ready: false as const };
  }

  const [all, demand, distributors, moves] = await Promise.all([
    loadPurchases(),
    getOpenDemand(),
    getDistributors(),
    client<{ id: string; purchaseId: string; number: string; instruction: string; createdAt: Date }[]>`
      SELECT m.id, m.purchase_id AS "purchaseId", p.number, m.instruction, m.created_at AS "createdAt"
      FROM buy_moves m JOIN buy_purchases p ON p.id = m.purchase_id
      WHERE m.done_at IS NULL
      ORDER BY m.created_at
    `,
  ]);

  const monthAgo = Date.now() - 30 * 86_400_000;
  const purchases = all.filter(
    (p) => p.status !== 'landed' || p.openMoves > 0 || new Date(p.createdAt).getTime() > monthAgo,
  );

  const toBuy = demand
    .filter((row) => row.bottles - row.covered > 0)
    .sort((a, b) => a.purpose.localeCompare(b.purpose) || a.wine.localeCompare(b.wine));

  return {
    ready: true as const,
    purchases,
    toBuy,
    distributors,
    moves,
    counts: {
      needsPurpose: purchases.filter((p) => p.status !== 'cancelled' && p.untagged > 0).length,
      bought: purchases.filter((p) => p.status === 'bought').length,
      shipping: purchases.filter((p) => p.status === 'shipping').length,
      atCoterie: purchases.filter((p) => p.status === 'at_coterie').length,
      overdue: purchases.filter((p) => p.overdue).length,
      toAction: moves.length,
      toBuy: toBuy.length,
      landedRecent: purchases.filter((p) => p.status === 'landed').length,
    },
  };
});

export default getBoard;
