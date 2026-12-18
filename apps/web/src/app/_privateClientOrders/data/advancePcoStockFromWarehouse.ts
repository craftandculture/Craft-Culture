import { and, eq, inArray, isNull, ne } from 'drizzle-orm';

import db from '@/database/client';
import {
  privateClientOrderActivityLogs,
  privateClientOrderItems,
  privateClientOrders,
  zohoSalesOrders,
} from '@/database/schema';

import {
  STOCK_STATUS_FOR_STAGE,
  type WarehouseStage,
  advancesTo,
  pcoNumberInReference,
} from '../utils/warehouseStockStage';

const STAGE_LABEL: Record<WarehouseStage, string> = {
  packed: 'Packed',
  dispatched: 'To Distributor',
  arrived: 'At Distributor',
};

/**
 * Move a PCO's stock lines on when the warehouse packs or dispatches its order
 *
 * The warehouse works on Zoho orders (SO-00346) and sometimes on the PCO
 * itself; the PCO is found from either. A Zoho order belongs to the PCO that
 * stored its id, or, while that PCO has no Zoho order linked, to the PCO its
 * reference quotes (the same rule the release-owner lookup uses, so a trade
 * order that merely quotes a PCO number cannot move another order's lines).
 *
 * Lines only move forward (see `advancesTo`). Each PCO gets one activity-log
 * entry saying which warehouse step moved it. No notifications: the
 * distributor already hears about picks and dispatches from the warehouse
 * updates.
 *
 * Never throws: a failure here must not undo or block a pick or a dispatch.
 *
 * @example
 *   await advancePcoStockFromWarehouse({ orderIds: [pickList.orderId], stage: 'packed', userId, source: 'Pick list PL-0123' });
 *
 * @param params.orderIds - Warehouse order ids: Zoho sales order rows or PCO ids
 * @param params.stage - 'packed' (pick list completed), 'dispatched', or 'arrived' (batch marked delivered)
 * @param params.userId - Who did the warehouse step
 * @param params.source - What did it, for the activity log ("Pick list PL-0123")
 * @returns How many PCO lines moved
 */
const advancePcoStockFromWarehouse = async ({
  orderIds,
  stage,
  userId,
  source,
}: {
  orderIds: (string | null | undefined)[];
  stage: WarehouseStage;
  userId?: string | null;
  source: string;
}) => {
  const ids = [...new Set(orderIds.filter((id): id is string => !!id))];
  if (ids.length === 0) return 0;

  try {
    const pcoIds = new Set<string>();

    const direct = await db
      .select({ id: privateClientOrders.id })
      .from(privateClientOrders)
      .where(inArray(privateClientOrders.id, ids));
    for (const row of direct) pcoIds.add(row.id);

    const zohoRows = await db
      .select({
        zohoSalesOrderId: zohoSalesOrders.zohoSalesOrderId,
        referenceNumber: zohoSalesOrders.referenceNumber,
      })
      .from(zohoSalesOrders)
      .where(inArray(zohoSalesOrders.id, ids));

    if (zohoRows.length > 0) {
      const linked = await db
        .select({ id: privateClientOrders.id, zohoSalesOrderId: privateClientOrders.zohoSalesOrderId })
        .from(privateClientOrders)
        .where(
          inArray(
            privateClientOrders.zohoSalesOrderId,
            zohoRows.map((row) => row.zohoSalesOrderId),
          ),
        );
      for (const row of linked) pcoIds.add(row.id);

      const linkedZohoIds = new Set(linked.map((row) => row.zohoSalesOrderId));
      const numbers = [
        ...new Set(
          zohoRows
            .filter((row) => !linkedZohoIds.has(row.zohoSalesOrderId))
            .map((row) => pcoNumberInReference(row.referenceNumber))
            .filter((n): n is string => !!n),
        ),
      ];

      if (numbers.length > 0) {
        const byReference = await db
          .select({ id: privateClientOrders.id })
          .from(privateClientOrders)
          .where(
            and(
              inArray(privateClientOrders.orderNumber, numbers),
              isNull(privateClientOrders.zohoSalesOrderId),
            ),
          );
        for (const row of byReference) pcoIds.add(row.id);
      }
    }

    if (pcoIds.size === 0) return 0;

    const items = await db
      .select({
        id: privateClientOrderItems.id,
        orderId: privateClientOrderItems.orderId,
        stockStatus: privateClientOrderItems.stockStatus,
      })
      .from(privateClientOrderItems)
      .innerJoin(privateClientOrders, eq(privateClientOrders.id, privateClientOrderItems.orderId))
      .where(
        and(
          inArray(privateClientOrderItems.orderId, [...pcoIds]),
          ne(privateClientOrders.status, 'cancelled'),
        ),
      );

    const moving = items.filter((item) => advancesTo(item.stockStatus, stage));
    if (moving.length === 0) return 0;

    const now = new Date();
    const newStatus = STOCK_STATUS_FOR_STAGE[stage];

    await db
      .update(privateClientOrderItems)
      .set({ stockStatus: newStatus, updatedAt: now })
      .where(inArray(privateClientOrderItems.id, moving.map((item) => item.id)));

    const byOrder = new Map<string, string[]>();
    for (const item of moving) {
      byOrder.set(item.orderId, [...(byOrder.get(item.orderId) ?? []), item.id]);
    }

    await db.insert(privateClientOrderActivityLogs).values(
      [...byOrder].map(([orderId, itemIds]) => ({
        orderId,
        userId: userId ?? null,
        action: 'stock_status_bulk_updated',
        notes: `${source}: ${itemIds.length} line${itemIds.length === 1 ? '' : 's'} marked ${STAGE_LABEL[stage]}`,
        metadata: { itemIds, itemCount: itemIds.length, newStockStatus: newStatus, fromWarehouse: true },
      })),
    );

    return moving.length;
  } catch (error) {
    console.error('advancePcoStockFromWarehouse failed', { stage, ids, error });
    return 0;
  }
};

export default advancePcoStockFromWarehouse;
