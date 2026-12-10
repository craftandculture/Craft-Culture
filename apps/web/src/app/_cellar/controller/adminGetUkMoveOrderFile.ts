import { TRPCError } from '@trpc/server';
import { eq, inArray } from 'drizzle-orm';
import { z } from 'zod';

import buildVisionOrder from '@/app/_vision/utils/buildVisionOrder';
import db from '@/database/client';
import {
  cellarUkHoldings,
  cellarUkMoveItems,
  cellarUkMoves,
  partnerClientCodes,
} from '@/database/schema';
import { staffAdminProcedure } from '@/lib/trpc/procedures';

const address = z.object({
  name: z.string().trim().max(50),
  line1: z.string().trim().max(50),
  line2: z.string().trim().max(50).nullish(),
  line3: z.string().trim().max(50).nullish(),
  town: z.string().trim().max(50),
  postcode: z.string().trim().max(15).nullish(),
  country: z.string().trim().toUpperCase().length(2),
});

/**
 * The Vision export order for a member's UK move, to send to Coterie Vaults
 *
 * Built from the move's lines (rotation and line, which is how Vision picks a
 * reserve account), valued per case from the holdings snapshot, and limited
 * to the member's reserve by their PC code. Collection details are typed in
 * the moment the forwarder books: Vision will not release underbond goods to
 * a haulier it was not told about.
 *
 * Nothing is saved or sent. The file is returned for download (and, once the
 * API is live, for posting to /service/Order); problems come back as a list.
 *
 * @example
 *   const { xml, fileName, problems } =
 *     await trpcClient.cellar.admin.getUkMoveOrderFile.mutate({ moveId, ... });
 */
const adminGetUkMoveOrderFile = staffAdminProcedure
  .input(
    z.object({
      moveId: z.string().uuid(),
      /** The forwarder arranging the export: Vision's delivery point for type X */
      exporter: address,
      consignee: address,
      collection: z.object({
        by: z.string().trim().max(50),
        vehicleRegistration: z.string().trim().max(15),
        date: z.coerce.date(),
        time: z.string().trim(),
      }),
      contactName: z.string().trim().max(50).nullish(),
      contactPhone: z.string().trim().max(30).nullish(),
    }),
  )
  .mutation(async ({ input }) => {
    const [move] = await db
      .select({ moveNumber: cellarUkMoves.moveNumber, partnerId: cellarUkMoves.partnerId })
      .from(cellarUkMoves)
      .where(eq(cellarUkMoves.id, input.moveId));

    if (!move) throw new TRPCError({ code: 'NOT_FOUND', message: 'Move not found' });

    const items = await db
      .select()
      .from(cellarUkMoveItems)
      .where(eq(cellarUkMoveItems.moveId, input.moveId))
      .orderBy(cellarUkMoveItems.rotation, cellarUkMoveItems.line);

    const holdings = items.length
      ? await db
          .select({
            rotation: cellarUkHoldings.rotation,
            line: cellarUkHoldings.line,
            gbpValue: cellarUkHoldings.gbpValue,
            totalBottles: cellarUkHoldings.totalBottles,
          })
          .from(cellarUkHoldings)
          .where(inArray(cellarUkHoldings.rotation, [...new Set(items.map((item) => item.rotation))]))
      : [];

    /* The holdings value is the whole line's, in GBP: spread per bottle, then per case */
    const perBottle = new Map(
      holdings
        .filter((row) => row.gbpValue && row.totalBottles > 0)
        .map((row) => [`${row.rotation}#${row.line}`, row.gbpValue! / row.totalBottles]),
    );

    const [code] = await db
      .select({ code: partnerClientCodes.code })
      .from(partnerClientCodes)
      .where(eq(partnerClientCodes.partnerId, move.partnerId));

    /* Vision reserve codes are letters and numbers only: PC-1005 is reserve PC1005 */
    const reserve = code?.code.replace(/[^A-Za-z0-9]/g, '') || null;

    return buildVisionOrder({
      underBondType: 'X',
      documentRef: move.moveNumber,
      deliveryPointRef: reserve ?? move.moveNumber,
      orderDate: new Date(),
      deliveryPoint: input.exporter,
      consignee: input.consignee,
      collection: input.collection,
      contactName: input.contactName,
      contactPhone: input.contactPhone,
      customerPoRef: move.moveNumber,
      reserveCustomer: reserve,
      lines: items.map((item) => {
        const bottle = perBottle.get(`${item.rotation}#${item.line}`);
        return {
          lwin18: item.lwin18,
          rotation: item.rotation,
          rotationLine: item.line || null,
          cases: item.cases,
          singles: item.singles,
          salesPricePerCase: bottle ? Math.round(bottle * (item.bottlesPerCase ?? 1) * 100) / 100 : null,
        };
      }),
    });
  });

export default adminGetUkMoveOrderFile;
