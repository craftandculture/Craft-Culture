import { TRPCError } from '@trpc/server';
import { eq } from 'drizzle-orm';

import db from '@/database/client';
import { wmsLocations, wmsPallets, wmsStockMovements } from '@/database/schema';
import { wmsOperatorProcedure } from '@/lib/trpc/procedures';

import { movePalletSchema } from '../schemas/palletSchema';
import generateMovementNumber from '../utils/generateMovementNumber';

/**
 * Move a sealed pallet to a location (bay)
 *
 * @example
 *   await trpcClient.wms.admin.pallets.move.mutate({
 *     palletId: "pallet-uuid",
 *     toLocationId: "location-uuid"
 *   });
 */
const adminMovePallet = wmsOperatorProcedure
  .input(movePalletSchema)
  .mutation(async ({ input, ctx }) => {
    const { palletId, toLocationId } = input;

    // Get pallet
    const [pallet] = await db
      .select()
      .from(wmsPallets)
      .where(eq(wmsPallets.id, palletId));

    if (!pallet) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Pallet not found',
      });
    }

    if (pallet.status !== 'sealed' && pallet.status !== 'active') {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: `Cannot move a ${pallet.status} pallet`,
      });
    }

    /*
      A pallet move changes only the pallet's bay, not the stock rows of the
      cases on it, so the system would keep sending pickers to the old bay.
      Pallets are not in use (one empty test pallet, no move ever, 20 Dec
      2026); until moving one also moves its stock, a loaded pallet is moved
      with Transfer.
    */
    if ((pallet.totalCases ?? 0) > 0) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'A pallet with cases on it cannot be moved here yet. Move the cases with Transfer so the stock moves with them.',
      });
    }

    // Get destination location
    const [toLocation] = await db
      .select()
      .from(wmsLocations)
      .where(eq(wmsLocations.id, toLocationId));

    if (!toLocation) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Destination location not found',
      });
    }

    // Get previous location for movement record
    let fromLocation = null;
    if (pallet.locationId) {
      [fromLocation] = await db
        .select()
        .from(wmsLocations)
        .where(eq(wmsLocations.id, pallet.locationId));
    }

    // Update pallet location
    const [movedPallet] = await db
      .update(wmsPallets)
      .set({
        locationId: toLocationId,
        updatedAt: new Date(),
      })
      .where(eq(wmsPallets.id, palletId))
      .returning();

    // Create movement record
    const movementNumber = await generateMovementNumber();
    await db.insert(wmsStockMovements).values({
      movementNumber,
      movementType: 'pallet_move',
      lwin18: 'PALLET',
      productName: `Pallet ${pallet.palletCode}`,
      quantityCases: pallet.totalCases,
      quantityBottles: 0,
      fromLocationId: pallet.locationId,
      toLocationId,
      // Whose pallet: the ledger has no owner_id/owner_name columns
      fromOwnerId: pallet.ownerId,
      performedBy: ctx.user.id,
      notes: `Pallet ${pallet.palletCode} moved to ${toLocation.locationCode}`,
      scannedBarcodes: [pallet.barcode],
    });

    return {
      success: true,
      pallet: movedPallet,
      fromLocation: fromLocation?.locationCode || null,
      toLocation: toLocation.locationCode,
      message: `Pallet ${pallet.palletCode} moved to ${toLocation.locationCode}`,
    };
  });

export default adminMovePallet;
