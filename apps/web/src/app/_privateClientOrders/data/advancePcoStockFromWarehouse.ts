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

/*
  The order status the warehouse may set, and the statuses it may set it from.
  Forward only, never past the distributor: from "with distributor" on, the
  distributor moves the order (out for delivery, delivered, or collected for a
  member). Dispatch before the client has paid leaves the status alone. A
  payment recorded later still records (its own date fields); only the status
  skips the payment steps, as dispatch always has.
*/
const AFTER_PAYMENT = [
  'client_paid',
  'awaiting_distributor_payment',
  'distributor_paid',
  'awaiting_partner_payment',
  'partner_paid',
  'scheduling_delivery',
  'delivery_scheduled',
] as const;
const HEADER_STEP: Partial<
  Record<WarehouseStage, { to: 'stock_in_transit' | 'with_distributor'; from: readonly (typeof privateClientOrders.$inferSelect.status)[] }>
> = {
  dispatched: { to: 'stock_in_transit', from: AFTER_PAYMENT },
  arrived: { to: 'with_distributor', from: [...AFTER_PAYMENT, 'stock_in_transit'] },
};

/**
 * Move PCO order statuses on with the warehouse, forward only (see HEADER_STEP)
 *
 * The warehouse used to set the status only on a PCO dispatched under its own
 * id, so a PCO shipped as its Zoho order stayed "Client Paid" (PCO-2026-00140,
 * 19 Dec 2026), and it set it whatever the status was, so marking a batch
 * delivered moved a delivered order back to "with distributor".
 */
const advanceHeaders = async (pcoIds: string[], stage: WarehouseStage, userId: string | null, source: string) => {
  const step = HEADER_STEP[stage];
  if (!step || pcoIds.length === 0) return;

  const moving = await db
    .select({ id: privateClientOrders.id, status: privateClientOrders.status })
    .from(privateClientOrders)
    .where(and(inArray(privateClientOrders.id, pcoIds), inArray(privateClientOrders.status, [...step.from])));
  if (moving.length === 0) return;

  const moved = await db
    .update(privateClientOrders)
    .set({ status: step.to, updatedAt: new Date() })
    .where(
      and(
        inArray(
          privateClientOrders.id,
          moving.map((order) => order.id),
        ),
        inArray(privateClientOrders.status, [...step.from]),
      ),
    )
    .returning({ id: privateClientOrders.id });
  const movedIds = new Set(moved.map((order) => order.id));

  const entries = moving.filter((order) => movedIds.has(order.id));
  if (entries.length === 0) return;
  await db.insert(privateClientOrderActivityLogs).values(
    entries.map((order) => ({
      orderId: order.id,
      userId,
      action: 'status_changed',
      previousStatus: order.status,
      newStatus: step.to,
      notes: `${source}: status moved from ${order.status} to ${step.to} by the warehouse`,
      metadata: { fromWarehouse: true },
    })),
  );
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
 * The order status moves too, forward only and never past the distributor
 * (see advanceHeaders). Lines only move forward (see `advancesTo`). Each PCO gets one activity-log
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

    await advanceHeaders([...pcoIds], stage, userId ?? null, source);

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
