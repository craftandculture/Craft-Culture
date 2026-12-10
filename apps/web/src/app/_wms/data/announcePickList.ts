import { asc, eq } from 'drizzle-orm';

import db from '@/database/client';
import { users, wmsLocations, wmsPickListItems, wmsPickLists } from '@/database/schema';
import escapeSlackText from '@/lib/slack/escapeSlackText';
import serverConfig from '@/server.config';
import logger from '@/utils/logger';

import describeOrder from './describeOrder';
import { isSingleLwin18 } from '../utils/describeStockQuantity';
import postWarehouseSlack from '../utils/postWarehouseSlack';

export type PickListEvent = 'released' | 'started' | 'completed' | 'cancelled';

const HEAD: Record<PickListEvent, string> = {
  released: ':clipboard: *New pick list*',
  started: ':runner: *Picking started*',
  completed: ':white_check_mark: *Pick complete*',
  cancelled: ':x: *Pick list cancelled*',
};

/**
 * Tell #warehouse-activity about a pick list: released, started, completed
 * or cancelled, with the order, who it is for, and every line on it
 *
 * Reads the list back from the database, so callers only pass its id.
 * Never throws: the warehouse keeps working if Slack does not.
 *
 * @param pickListId - The pick list
 * @param event - What just happened
 * @param actorName - Who did it, when known
 * @returns null when posted, otherwise why it did not go
 */
const announcePickList = async (pickListId: string, event: PickListEvent, actorName?: string | null) => {
  try {
    const [pl] = await db.select().from(wmsPickLists).where(eq(wmsPickLists.id, pickListId));
    if (!pl) return 'Pick list not found';

    const items = await db
      .select({
        name: wmsPickListItems.productName,
        cases: wmsPickListItems.quantityCases,
        bottles: wmsPickListItems.quantityBottles,
        lwin18: wmsPickListItems.lwin18,
        picked: wmsPickListItems.pickedQuantity,
        location: wmsLocations.locationCode,
      })
      .from(wmsPickListItems)
      .leftJoin(wmsLocations, eq(wmsLocations.id, wmsPickListItems.suggestedLocationId))
      .where(eq(wmsPickListItems.pickListId, pickListId))
      .orderBy(asc(wmsLocations.locationCode));

    // Name the person who actually closed the list, so a re-sent post is right too
    const [closer] = pl.completedBy
      ? await db.select({ name: users.name }).from(users).where(eq(users.id, pl.completedBy))
      : [];
    const completedBy = closer?.name ?? actorName;

    const [assignee] = pl.assignedTo
      ? await db.select({ name: users.name }).from(users).where(eq(users.id, pl.assignedTo))
      : [];

    const order = await describeOrder(pl.orderId, pl.orderNumber);
    const link = `<${serverConfig.appUrl}/platform/admin/wms/pick/${pl.id}|${escapeSlackText(pl.pickListNumber)}>`;

    /* A single-bottle row (pack 01) counts bottles in its case column */
    const bottlesOf = (i: (typeof items)[number]) =>
      i.bottles ?? (isSingleLwin18(i.lwin18) ? i.cases : 0);
    const cases = items.reduce(
      (n, i) => n + (i.bottles || isSingleLwin18(i.lwin18) ? 0 : i.cases),
      0,
    );
    const bottles = items.reduce((n, i) => n + bottlesOf(i), 0);
    const size = [cases && `${cases} case${cases === 1 ? '' : 's'}`, bottles && `${bottles} bottle${bottles === 1 ? '' : 's'}`]
      .filter(Boolean)
      .join(' + ');

    const lines = items
      .slice(0, 15)
      .map((i) => {
        const qty = i.bottles
          ? `${i.bottles} btl (split case)`
          : isSingleLwin18(i.lwin18)
            ? `${i.cases} btl`
            : `${i.cases} cs`;
        return `• ${qty}  ${escapeSlackText(i.name)}${i.location && event === 'released' ? `  _${escapeSlackText(i.location)}_` : ''}`;
      });
    if (items.length > 15) lines.push(`…and ${items.length - 15} more lines`);

    let meta = `${items.length} line${items.length === 1 ? '' : 's'} · ${size || 'no quantities'}`;
    if (event === 'released' && assignee) meta += ` · assigned to ${escapeSlackText(assignee.name)}`;
    if (event === 'started' && actorName) meta += ` · ${escapeSlackText(actorName)}`;
    if (event === 'completed') {
      const mins = pl.startedAt && pl.completedAt ? Math.round((pl.completedAt.getTime() - pl.startedAt.getTime()) / 60000) : null;
      meta += `${completedBy ? ` · by ${escapeSlackText(completedBy)}` : ''}${mins !== null ? ` · ${mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)}h ${mins % 60}m`}` : ''}`;
    }
    if (event === 'cancelled' && actorName) meta += ` · by ${escapeSlackText(actorName)}`;

    const showLines = event === 'released' || event === 'completed';
    return await postWarehouseSlack(
      [`${HEAD[event]} ${link} · ${order}`, meta, showLines ? lines.join('\n') : ''].filter(Boolean).join('\n'),
    );
  } catch (error) {
    // Best effort only: never fail the warehouse action, but leave a trace
    const message = error instanceof Error ? error.message : String(error);
    logger.error('Warehouse activity: could not build the post', { error: message });
    return `Could not build the post: ${message}`;
  }
};

export default announcePickList;
