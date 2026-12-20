import { and, eq, inArray, like, sql } from 'drizzle-orm';

import db from '@/database/client';
import { wmsPickListItems, wmsPickLists } from '@/database/schema';
import logger from '@/utils/logger';

import resyncPickList from './resyncPickList';

/** Wine, vintage and size of a dashed LWIN18, whatever the pack: `1121359-2004-00750` */
const wineOf = (lwin18: string | null | undefined) => {
  const parts = String(lwin18 ?? '').split('-');
  return parts.length === 4 ? `${parts[0]}-${parts[1]}-${parts[3]}` : null;
};

/**
 * Re-sync the open pick lists that were waiting for wine that has just arrived
 *
 * An order released before its wine was received gets lines marked
 * "UNRESOLVED: no matching stock", with no bay and no hold. Nothing came back
 * to them when the wine landed: the line stayed unresolved until someone
 * pressed Re-sync, and meanwhile any other order could take the new cases
 * (PCO-2026-00140 / PL-2026-0245, 19 Dec 2026). Called after each receipt for
 * the wine received; the re-sync points the line at the new stock and holds it.
 *
 * Never throws: the receipt is already booked.
 *
 * @example
 *   await resyncWaitingPickLists('1121359-2004-03-00750');
 *
 * @param lwin18 - The wine just received, any pack
 * @returns The pick lists re-synced
 */
const resyncWaitingPickLists = async (lwin18: string) => {
  const wine = wineOf(lwin18);
  if (!wine) return [];

  try {
    const waiting = await db
      .select({
        pickListId: wmsPickListItems.pickListId,
        pickListNumber: wmsPickLists.pickListNumber,
        lwin18: wmsPickListItems.lwin18,
      })
      .from(wmsPickListItems)
      .innerJoin(wmsPickLists, eq(wmsPickLists.id, wmsPickListItems.pickListId))
      .where(
        and(
          inArray(wmsPickLists.status, ['pending', 'in_progress']),
          sql`${wmsPickListItems.isPicked} IS NOT TRUE`,
          sql`COALESCE(${wmsPickListItems.pickedQuantity}, 0) = 0`,
          like(wmsPickListItems.notes, 'UNRESOLVED%'),
          like(wmsPickListItems.lwin18, `${lwin18.split('-')[0]}-%`),
        ),
      );

    const lists = new Map<string, string>();
    for (const row of waiting) {
      if (wineOf(row.lwin18) === wine) lists.set(row.pickListId, row.pickListNumber);
    }

    const done: string[] = [];
    for (const [pickListId, pickListNumber] of lists) {
      try {
        await resyncPickList({ pickListId });
        done.push(pickListNumber);
      } catch (error) {
        logger.error('Could not re-sync a pick list waiting for received wine', { pickListNumber, lwin18, error });
      }
    }
    if (done.length > 0) logger.info('Pick lists re-synced after receipt', { lwin18, done });
    return done;
  } catch (error) {
    logger.error('resyncWaitingPickLists failed', { lwin18, error });
    return [];
  }
};

export default resyncWaitingPickLists;
