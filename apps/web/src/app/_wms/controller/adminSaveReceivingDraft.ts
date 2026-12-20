import { TRPCError } from '@trpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';

import db from '@/database/client';
import { logisticsShipments, wmsReceivingDrafts } from '@/database/schema';
import { wmsOperatorProcedure } from '@/lib/trpc/procedures';

/**
 * Schema for a single draft item
 */
const draftItemSchema = z.object({
  id: z.string(),
  shipmentItemId: z.string().nullable(),
  baseItemId: z.string().nullable(),
  productName: z.string(),
  producer: z.string().nullable().optional(),
  vintage: z.number().nullable().optional(),
  lwin: z.string().nullable().optional(),
  expectedCases: z.number().int().min(0),
  receivedCases: z.number().int().min(0),
  expectedBottlesPerCase: z.number().int().min(1),
  expectedBottleSizeMl: z.number().int().min(1),
  receivedBottlesPerCase: z.number().int().min(1),
  receivedBottleSizeMl: z.number().int().min(1),
  packChanged: z.boolean(),
  isAddedItem: z.boolean(),
  isChecked: z.boolean(),
  isCommitted: z.boolean().optional(),
  /** Not found on the dock: kept so a reload does not bring the line back */
  isSkipped: z.boolean().optional(),
  committedAt: z.string().optional(),
  locationAssignments: z.array(z.object({
    locationId: z.string().uuid(),
    locationCode: z.string(),
    cases: z.number().int().min(0),
    labelsPrinted: z.boolean(),
    isPalletized: z.boolean().optional(),
  })).optional(),
  lotNumber: z.string().optional(),
  locationId: z.string().uuid().optional(),
  expiryDate: z.string().optional(),
  notes: z.string().optional(),
  photos: z.array(z.string().url()).optional(),
});

/**
 * Save or update a receiving draft for a shipment
 *
 * Allows receiving to be done over multiple sessions (can take hours)
 * Called automatically when items are checked off
 *
 * @example
 *   await trpcClient.wms.admin.receiving.saveDraft.mutate({
 *     shipmentId: 'uuid',
 *     items: [...],
 *     notes: 'Some notes',
 *   });
 */
const adminSaveReceivingDraft = wmsOperatorProcedure
  .input(
    z.object({
      shipmentId: z.string().uuid(),
      items: z.array(draftItemSchema),
      notes: z.string().optional(),
      /** The draft's last save this screen knows of; a newer one was made elsewhere */
      baseModifiedAt: z.string().datetime().optional(),
    }),
  )
  .mutation(async ({ input, ctx }) => {
    const { shipmentId, items, notes, baseModifiedAt } = input;
    const now = new Date();

    // A finished shipment's draft is gone; a tablet still open on it must not bring it back
    const [shipment] = await db
      .select({ status: logisticsShipments.status })
      .from(logisticsShipments)
      .where(eq(logisticsShipments.id, shipmentId));
    if (shipment?.status === 'delivered') {
      throw new TRPCError({ code: 'CONFLICT', message: 'This shipment has been finished. Go back to the receiving list.' });
    }

    // Check if draft already exists
    const [existing] = await db
      .select({ id: wmsReceivingDrafts.id, lastModifiedAt: wmsReceivingDrafts.lastModifiedAt })
      .from(wmsReceivingDrafts)
      .where(eq(wmsReceivingDrafts.shipmentId, shipmentId));

    if (existing) {
      /*
        Two tablets on one shipment each saved the whole draft over the other,
        so one tablet's confirmed lines, bays and added wines vanished and came
        back unconfirmed. A save from a screen that has not seen the latest
        draft is refused; that screen reloads and carries on from it.
      */
      if (
        baseModifiedAt &&
        existing.lastModifiedAt &&
        existing.lastModifiedAt.getTime() > new Date(baseModifiedAt).getTime()
      ) {
        throw new TRPCError({
          code: 'CONFLICT',
          message: 'This shipment was changed on another device. Reload to carry on from there.',
        });
      }

      // Update existing draft
      await db
        .update(wmsReceivingDrafts)
        .set({
          items,
          notes,
          lastModifiedBy: ctx.user.id,
          lastModifiedAt: now,
          updatedAt: now,
        })
        .where(eq(wmsReceivingDrafts.id, existing.id));

      return { success: true, draftId: existing.id, action: 'updated' as const, lastModifiedAt: now.toISOString() };
    }

    // Create new draft
    const [draft] = await db
      .insert(wmsReceivingDrafts)
      .values({
        shipmentId,
        items,
        notes,
        lastModifiedBy: ctx.user.id,
        lastModifiedAt: now,
      })
      .returning({ id: wmsReceivingDrafts.id });

    return { success: true, draftId: draft!.id, action: 'created' as const, lastModifiedAt: now.toISOString() };
  });

export default adminSaveReceivingDraft;
