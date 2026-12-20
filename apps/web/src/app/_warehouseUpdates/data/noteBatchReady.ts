import { and, desc, eq, inArray } from 'drizzle-orm';

import { SILENT_ORDER_DISTRIBUTOR_IDS } from '@/app/_privateClientOrders/constants';
import db from '@/database/client';
import {
  privateClientOrders,
  wmsDeliveryNotes,
  wmsDispatchBatchOrders,
  wmsDispatchBatches,
  zohoSalesOrders,
} from '@/database/schema';
import logger from '@/utils/logger';

import describeUpdateOrder from './describeUpdateOrder';
import getWarehouseUpdatePartners from './getWarehouseUpdatePartners';
import recordWarehouseUpdate from './recordWarehouseUpdate';

/**
 * Record that a dispatch batch is ready to go (staged) or has gone
 * (dispatched), for its distributor's ready for dispatch email
 *
 * One email per batch, whichever comes first: a batch staged and then
 * dispatched is told once. Sent straight away. Only for distributors
 * switched on. Never throws.
 *
 * @param batchId - The dispatch batch
 * @param stage - Staged or dispatched
 */
const noteBatchReady = async (batchId: string, stage: 'staged' | 'dispatched') => {
  try {
    const [batch] = await db.select().from(wmsDispatchBatches).where(eq(wmsDispatchBatches.id, batchId)).limit(1);
    if (!batch) return;
    const prefs = (await getWarehouseUpdatePartners()).get(batch.distributorId);
    if (!prefs) return;

    const batchOrders = await db
      .select({ orderId: wmsDispatchBatchOrders.orderId, orderNumber: wmsDispatchBatchOrders.orderNumber })
      .from(wmsDispatchBatchOrders)
      .where(eq(wmsDispatchBatchOrders.batchId, batchId));
    /*
      Orders C&C processes for a silent distributor are never told to it
      (SILENT_ORDER_DISTRIBUTOR_IDS); the picked and summary emails already
      leave them out, but this one listed them with the client's name.
    */
    const zohoLinks = await db
      .select({ id: zohoSalesOrders.id, pcoId: zohoSalesOrders.privateClientOrderId })
      .from(zohoSalesOrders)
      .where(
        inArray(
          zohoSalesOrders.id,
          batchOrders.map((o) => o.orderId),
        ),
      );
    const pcoOf = new Map(batchOrders.map((o) => [o.orderId, o.orderId]));
    for (const link of zohoLinks) pcoOf.set(link.id, link.pcoId ?? '');
    const pcoIds = [...new Set([...pcoOf.values()].filter(Boolean))];
    const silentPcos = pcoIds.length
      ? await db
          .select({ id: privateClientOrders.id })
          .from(privateClientOrders)
          .where(
            and(
              inArray(privateClientOrders.id, pcoIds),
              inArray(privateClientOrders.distributorId, [...SILENT_ORDER_DISTRIBUTOR_IDS]),
            ),
          )
      : [];
    const silent = new Set(silentPcos.map((pco) => pco.id));
    const toldOrders = batchOrders.filter((o) => !silent.has(pcoOf.get(o.orderId) ?? ''));
    if (toldOrders.length === 0) return;

    const [note] = await db
      .select({ number: wmsDeliveryNotes.deliveryNoteNumber, url: wmsDeliveryNotes.pdfUrl })
      .from(wmsDeliveryNotes)
      .where(eq(wmsDeliveryNotes.batchId, batchId))
      .orderBy(desc(wmsDeliveryNotes.createdAt))
      .limit(1);

    const orders = await Promise.all(toldOrders.map((o) => describeUpdateOrder(o.orderId, o.orderNumber)));

    await recordWarehouseUpdate({
      dedupeKey: `ready:${batchId}`,
      partnerId: batch.distributorId,
      kind: 'ready',
      batchId,
      data: {
        orders,
        batchNumber: batch.batchNumber,
        stage,
        cases: batch.totalCases,
        deliveryNoteNumber: note?.number ?? null,
        deliveryNoteUrl: note?.url ?? null,
      },
      sendAt: new Date(),
      status: 'pending',
    });
  } catch (error) {
    logger.error('Warehouse updates: could not record a dispatch', {
      batchId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};

export default noteBatchReady;
