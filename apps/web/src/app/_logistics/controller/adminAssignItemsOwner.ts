import { TRPCError } from '@trpc/server';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';

import db from '@/database/client';
import { logisticsShipmentItems, logisticsShipments, partners, wmsStock } from '@/database/schema';
import { adminProcedure } from '@/lib/trpc/procedures';

import syncReceivedAvailability from '../utils/syncReceivedAvailability';

/**
 * Give several lines of one shipment to an owner at once
 *
 * One supplier invoice often carries more than one owner's wine: C&C's own
 * Cult Wines pallet holds Cult's private-client lines. A shipment per owner
 * split one invoice across several jobs (Kevin, 11 Dec 2026); instead the
 * invoice stays one shipment and its lines name their owner. Receiving, the
 * partner portal and the landed emails all follow the line's owner.
 *
 * The shipment's own partner is stored as no override, so the line follows
 * the shipment if that changes. Lines already received are refused: their
 * stock has an owner of its own by then.
 *
 * @example
 *   await trpcClient.logistics.admin.assignItemsOwner.mutate({
 *     shipmentId, itemIds: [a, b], ownerId: cultId, notForSale: true,
 *   });
 */
const adminAssignItemsOwner = adminProcedure
  .input(
    z.object({
      shipmentId: z.string().uuid(),
      itemIds: z.array(z.string().uuid()).min(1).max(500),
      /** Null gives the lines back to the shipment's partner */
      ownerId: z.string().uuid().nullable(),
      /** Omitted leaves each line's availability as it is; null follows the shipment */
      notForSale: z.boolean().nullable().optional(),
      /** Reserved for orders: never listed, but an order may pick it */
      pickOnly: z.boolean().optional(),
    }),
  )
  .mutation(async ({ input }) => {
    const [shipment] = await db
      .select({ id: logisticsShipments.id, partnerId: logisticsShipments.partnerId })
      .from(logisticsShipments)
      .where(eq(logisticsShipments.id, input.shipmentId));
    if (!shipment) throw new TRPCError({ code: 'NOT_FOUND', message: 'Shipment not found' });

    const items = await db
      .select({ id: logisticsShipmentItems.id, lwin: logisticsShipmentItems.lwin, name: logisticsShipmentItems.productName })
      .from(logisticsShipmentItems)
      .where(and(eq(logisticsShipmentItems.shipmentId, shipment.id), inArray(logisticsShipmentItems.id, input.itemIds)));
    if (items.length !== new Set(input.itemIds).size) {
      throw new TRPCError({ code: 'BAD_REQUEST', message: 'Some of those lines are not on this shipment.' });
    }

    const lwins = items.map((item) => item.lwin).filter((lwin): lwin is string => !!lwin);
    if (lwins.length) {
      const received = await db
        .selectDistinct({ lwin: wmsStock.lwin18 })
        .from(wmsStock)
        .where(and(eq(wmsStock.shipmentId, shipment.id), inArray(wmsStock.lwin18, lwins)));
      if (received.length) {
        const names = items.filter((item) => received.some((r) => r.lwin === item.lwin)).map((item) => item.name);
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: `Already received, so the stock has its owner: ${names.slice(0, 3).join('; ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}. Untick those lines.`,
        });
      }
    }

    let ownerName: string | null = null;
    const overrideOwnerId = input.ownerId && input.ownerId !== shipment.partnerId ? input.ownerId : null;
    if (overrideOwnerId) {
      const [owner] = await db
        .select({ name: partners.businessName })
        .from(partners)
        .where(eq(partners.id, overrideOwnerId));
      if (!owner) throw new TRPCError({ code: 'NOT_FOUND', message: 'Owner not found' });
      ownerName = owner.name;
    }

    await db
      .update(logisticsShipmentItems)
      .set({
        overrideOwnerId,
        overrideOwnerName: ownerName,
        ...(input.notForSale !== undefined && { notForSale: input.notForSale }),
        ...(input.pickOnly !== undefined && { pickOnly: input.pickOnly }),
        updatedAt: new Date(),
      })
      .where(and(eq(logisticsShipmentItems.shipmentId, shipment.id), inArray(logisticsShipmentItems.id, input.itemIds)));

    if (input.notForSale !== undefined || input.pickOnly !== undefined) {
      await syncReceivedAvailability([shipment.id]);
    }

    return { updated: items.length, ownerName };
  });

export default adminAssignItemsOwner;
