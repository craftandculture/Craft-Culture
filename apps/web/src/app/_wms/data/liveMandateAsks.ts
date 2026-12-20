import { eq, inArray, sql } from 'drizzle-orm';

import { SELLABLE_STATUSES } from '@/app/_consignment/utils/mandateStatuses';
import db from '@/database/client';
import { saleMandateLots, saleMandates } from '@/database/schema';

import { mandateFloorCommissionPct } from '../utils/priceListPrice';

/**
 * The highest live offer ask on each stock row, and the price floor it sets,
 * as a subquery `live_mandates` (`stockId`, `ask`, `floor`)
 *
 * Joined through the offer's own parcels. It was joined by wine, any pack, so
 * Ihab's 6-bottle Lienhardt offer at $91.36 floored his 3-bottle lot of the
 * same wine at $96.17, against its own $75.41 (Sophie, 9 Dec 2026).
 *
 * The catalogue floors a price at it, and the Pricing Manager's "On price
 * list" chip counts it as a price, so both read this one subquery.
 *
 * @example
 *   const live = liveMandateAsks();
 *   db.select({ ask: sql`MAX(${live.ask})` }).from(wmsStock)
 *     .leftJoin(live, eq(live.stockId, wmsStock.id));
 */
const liveMandateAsks = () =>
  db
    .select({
      stockId: saleMandateLots.stockId,
      ask: sql<number>`MAX(${saleMandates.askPerBottleUsd})`.as('ask'),
      /*
        And the floor each offer sets: its ask ÷ (1 − its commission), at the
        rate agreed on the mandate where there is one, else the higher house
        rate (mandateFloorPerBottle). The ask alone, grossed up at the house
        rate, under-floored a mandate agreed at a higher commission.
      */
      floor: sql<number>`MAX(${saleMandates.askPerBottleUsd} / (1 - LEAST(GREATEST(COALESCE(${saleMandates.commissionPctOverride}, ${mandateFloorCommissionPct(null)}), 0), 99) / 100.0))`.as('ask_floor'),
    })
    .from(saleMandateLots)
    .innerJoin(saleMandates, eq(saleMandates.id, saleMandateLots.mandateId))
    .where(inArray(saleMandates.status, [...SELLABLE_STATUSES]))
    .groupBy(saleMandateLots.stockId)
    .as('live_mandates');

export default liveMandateAsks;
