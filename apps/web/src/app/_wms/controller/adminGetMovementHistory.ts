import { and, desc, eq, gte, inArray, like, lte, sql } from 'drizzle-orm';

import db from '@/database/client';
import {
  partners,
  privateClientOrders,
  users,
  wmsLocations,
  wmsPickLists,
  wmsStockMovements,
  zohoSalesOrders,
} from '@/database/schema';
import { wmsOperatorProcedure } from '@/lib/trpc/procedures';

import { getMovementHistorySchema } from '../schemas/stockQuerySchema';
import lwinPackAgnosticPattern from '../utils/lwinPackAgnosticPattern';

/**
 * Get stock movement history with filtering and pagination
 * Full audit trail of all warehouse operations
 *
 * @example
 *   await trpcClient.wms.admin.stock.getMovements.query({
 *     movementType: "transfer",
 *     limit: 50
 *   });
 */
const adminGetMovementHistory = wmsOperatorProcedure
  .input(getMovementHistorySchema)
  .query(async ({ input }) => {
    const { movementType, lwin18, allPacks, locationId, dateFrom, dateTo, limit, offset } = input;

    const conditions = [];

    if (movementType) {
      conditions.push(eq(wmsStockMovements.movementType, movementType));
    }

    if (lwin18) {
      const pattern = allPacks ? lwinPackAgnosticPattern(lwin18) : null;
      conditions.push(
        pattern ? like(wmsStockMovements.lwin18, pattern) : eq(wmsStockMovements.lwin18, lwin18),
      );
    }

    if (locationId) {
      conditions.push(
        sql`(${wmsStockMovements.fromLocationId} = ${locationId} OR ${wmsStockMovements.toLocationId} = ${locationId})`,
      );
    }

    if (dateFrom) {
      conditions.push(gte(wmsStockMovements.performedAt, dateFrom));
    }

    if (dateTo) {
      conditions.push(lte(wmsStockMovements.performedAt, dateTo));
    }

    // Get movements with user info
    const movements = await db
      .select({
        id: wmsStockMovements.id,
        movementNumber: wmsStockMovements.movementNumber,
        movementType: wmsStockMovements.movementType,
        lwin18: wmsStockMovements.lwin18,
        productName: wmsStockMovements.productName,
        quantityCases: wmsStockMovements.quantityCases,
        quantityBottles: wmsStockMovements.quantityBottles,
        fromLocationId: wmsStockMovements.fromLocationId,
        toLocationId: wmsStockMovements.toLocationId,
        lotNumber: wmsStockMovements.lotNumber,
        notes: wmsStockMovements.notes,
        reasonCode: wmsStockMovements.reasonCode,
        performedAt: wmsStockMovements.performedAt,
        performedById: wmsStockMovements.performedBy,
        performedByName: users.name,
        performedByEmail: users.email,
        orderId: wmsStockMovements.orderId,
        fromOwnerName: partners.businessName,
      })
      .from(wmsStockMovements)
      .leftJoin(users, eq(users.id, wmsStockMovements.performedBy))
      .leftJoin(partners, eq(partners.id, wmsStockMovements.fromOwnerId))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(wmsStockMovements.performedAt))
      .limit(limit)
      .offset(offset);

    // Get location codes for the movements
    const locationIds = new Set<string>();
    movements.forEach((m) => {
      if (m.fromLocationId) locationIds.add(m.fromLocationId);
      if (m.toLocationId) locationIds.add(m.toLocationId);
    });

    const locationMap = new Map<string, string>();
    if (locationIds.size > 0) {
      const locations = await db
        .select({
          id: wmsLocations.id,
          locationCode: wmsLocations.locationCode,
        })
        .from(wmsLocations)
        .where(sql`${wmsLocations.id} IN (${sql.join([...locationIds].map((id) => sql`${id}`), sql`, `)})`);

      locations.forEach((loc) => {
        locationMap.set(loc.id, loc.locationCode);
      });
    }

    /*
      Who a pick went to.

      The history said "Pick list PL-2026-0229" and nothing else, so finding
      the customer meant opening the pick list, then its order (Kevin, 7
      December 2026). Older picks carry no order of their own, so the pick
      list named in the note supplies it.
    */
    const pickListNumbers = [
      ...new Set(
        movements
          .map((m) => /PL-\d{4}-\d+/.exec(m.notes ?? '')?.[0])
          .filter((value): value is string => Boolean(value)),
      ),
    ];
    const pickLists =
      pickListNumbers.length > 0
        ? await db
            .select({
              pickListNumber: wmsPickLists.pickListNumber,
              orderId: wmsPickLists.orderId,
              orderNumber: wmsPickLists.orderNumber,
            })
            .from(wmsPickLists)
            .where(inArray(wmsPickLists.pickListNumber, pickListNumbers))
        : [];
    const pickListMap = new Map(pickLists.map((pl) => [pl.pickListNumber, pl]));
    const orderIdOf = (m: (typeof movements)[number]) => {
      const pl = /PL-\d{4}-\d+/.exec(m.notes ?? '')?.[0];

      return m.orderId ?? (pl ? pickListMap.get(pl)?.orderId : undefined) ?? null;
    };
    const orderIds = [
      ...new Set(movements.map(orderIdOf).filter((id): id is string => Boolean(id))),
    ];
    const [salesOrders, clientOrders] =
      orderIds.length > 0
        ? await Promise.all([
            db
              .select({
                id: zohoSalesOrders.id,
                orderNumber: zohoSalesOrders.salesOrderNumber,
                customer: zohoSalesOrders.customerName,
              })
              .from(zohoSalesOrders)
              .where(inArray(zohoSalesOrders.id, orderIds)),
            db
              .select({
                id: privateClientOrders.id,
                orderNumber: privateClientOrders.orderNumber,
                customer: privateClientOrders.clientName,
              })
              .from(privateClientOrders)
              .where(inArray(privateClientOrders.id, orderIds)),
          ])
        : [[], []];
    const orderMap = new Map(
      [...salesOrders, ...clientOrders].map((order) => [order.id, order]),
    );

    // Enrich movements with location codes
    const enrichedMovements = movements.map((m) => ({
      ...m,
      wentTo: (() => {
        const id = orderIdOf(m);
        const order = id ? orderMap.get(id) : undefined;
        const pl = /PL-\d{4}-\d+/.exec(m.notes ?? '')?.[0];

        if (order) {
          return { orderNumber: order.orderNumber, customer: order.customer };
        }

        const fallback = pl ? pickListMap.get(pl)?.orderNumber : undefined;

        return fallback ? { orderNumber: fallback, customer: null } : null;
      })(),
      fromLocationCode: m.fromLocationId ? locationMap.get(m.fromLocationId) : null,
      toLocationCode: m.toLocationId ? locationMap.get(m.toLocationId) : null,
      performedBy: {
        id: m.performedById,
        name: m.performedByName,
        email: m.performedByEmail,
      },
    }));

    // Get total count
    const [countResult] = await db
      .select({
        count: sql<number>`COUNT(*)::int`,
      })
      .from(wmsStockMovements)
      .where(conditions.length > 0 ? and(...conditions) : undefined);

    // Get movement type summary
    const typeSummary = await db
      .select({
        movementType: wmsStockMovements.movementType,
        count: sql<number>`COUNT(*)::int`,
        totalCases: sql<number>`SUM(${wmsStockMovements.quantityCases})::int`,
        totalBottles: sql<number>`COALESCE(SUM(${wmsStockMovements.quantityBottles}), 0)::int`,
      })
      .from(wmsStockMovements)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .groupBy(wmsStockMovements.movementType)
      .orderBy(desc(sql`COUNT(*)`));

    return {
      movements: enrichedMovements,
      pagination: {
        total: countResult?.count ?? 0,
        limit,
        offset,
        hasMore: offset + movements.length < (countResult?.count ?? 0),
      },
      summary: typeSummary,
    };
  });

export default adminGetMovementHistory;
