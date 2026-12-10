import { TRPCError } from '@trpc/server';
import { asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';

import normalizeLwin18 from '@/app/_lwin/utils/normalizeLwin18';
import buildVisionPreAdvice from '@/app/_vision/utils/buildVisionPreAdvice';
import db from '@/database/client';
import {
  logisticsShipmentItems,
  logisticsShipments,
  partnerClientCodes,
} from '@/database/schema';
import { staffAdminProcedure } from '@/lib/trpc/procedures';

/**
 * The full LWIN18 a line arrives as: its own when it has one, otherwise built
 * from the LWIN7 and the line's vintage, pack and size (1000 for NV, as Liv-ex does)
 */
const lineLwin18 = (item: {
  lwin: string | null;
  vintage: number | null;
  bottlesPerCase: number | null;
  bottleSizeMl: number | null;
}) => {
  const normalized = normalizeLwin18(item.lwin);
  if (normalized && /^\d{7}-\d{4}-\d{2}-\d{5}$/.test(normalized)) return normalized;
  const lwin7 = item.lwin?.replace(/\D/g, '').slice(0, 7);
  if (!lwin7 || lwin7.length < 7) return item.lwin ?? '';
  const pack = String(item.bottlesPerCase ?? 12).padStart(2, '0');
  const size = String(Math.round((item.bottleSizeMl ?? 750) / 10)).padStart(5, '0');
  return `${lwin7}-${item.vintage ?? 1000}-${pack}-${size}`;
};

/**
 * The Vision pre-advice for a shipment coming into Coterie Vaults
 *
 * One line per shipment line, costed per case in the currency it was bought
 * in (Vision must not be given a converted price), each tagged with its
 * owner's reserve code so a member's wine lands on their reserve. The
 * supplier and dates are typed in, since a shipment records where goods left
 * from, not always who sold them.
 *
 * Nothing is saved or sent: the file is returned for download.
 *
 * @example
 *   const { xml, fileName, problems } =
 *     await trpcClient.logistics.admin.getPreAdviceFile.mutate({ shipmentId, ... });
 */
const adminGetShipmentPreAdviceFile = staffAdminProcedure
  .input(
    z.object({
      shipmentId: z.string().uuid(),
      type: z.enum(['PUR', 'CTO', 'RCI', 'SPL']),
      expectedDeliveryDate: z.coerce.date(),
      supplier: z.object({
        name: z.string().trim().max(50),
        contactName: z.string().trim().max(50),
        line1: z.string().trim().max(50),
        line2: z.string().trim().max(50).nullish(),
        town: z.string().trim().max(50),
        postcode: z.string().trim().max(15).nullish(),
        country: z.string().trim().toUpperCase().length(2),
        phone: z.string().trim().max(30).nullish(),
        email: z.string().trim().email().max(50).nullish(),
      }),
      shipperName: z.string().trim().max(50).nullish(),
    }),
  )
  .mutation(async ({ input }) => {
    const [shipment] = await db
      .select({
        shipmentNumber: logisticsShipments.shipmentNumber,
        partnerId: logisticsShipments.partnerId,
        sourceCurrency: logisticsShipments.sourceCurrency,
        createdAt: logisticsShipments.createdAt,
      })
      .from(logisticsShipments)
      .where(eq(logisticsShipments.id, input.shipmentId));

    if (!shipment) throw new TRPCError({ code: 'NOT_FOUND', message: 'Shipment not found' });

    const items = await db
      .select()
      .from(logisticsShipmentItems)
      .where(eq(logisticsShipmentItems.shipmentId, input.shipmentId))
      .orderBy(asc(logisticsShipmentItems.sortOrder), asc(logisticsShipmentItems.createdAt));

    /* Each line's owner: its own override, else the shipment's partner */
    const owners = [
      ...new Set(
        items
          .map((item) => item.overrideOwnerId ?? shipment.partnerId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    const codes = owners.length
      ? await db
          .select({ partnerId: partnerClientCodes.partnerId, code: partnerClientCodes.code })
          .from(partnerClientCodes)
          .where(inArray(partnerClientCodes.partnerId, owners))
      : [];
    /* Only members have PC codes; C&C's own stock goes onto the main account */
    const reserveOf = new Map(codes.map((row) => [row.partnerId, row.code.replace(/[^A-Za-z0-9]/g, '')]));

    return buildVisionPreAdvice({
      type: input.type,
      poNumber: shipment.shipmentNumber,
      poDate: shipment.createdAt,
      expectedDeliveryDate: input.expectedDeliveryDate,
      supplier: input.supplier,
      shipperName: input.shipperName,
      lines: items.map((item) => {
        const bottlesPerCase = item.bottlesPerCase ?? 12;
        const owner = item.overrideOwnerId ?? shipment.partnerId;
        return {
          lwin18: lineLwin18(item),
          description: [item.productName, item.vintage].filter(Boolean).join(' '),
          brand: item.producer ?? '',
          vintage: item.vintage,
          bottlesPerCase,
          bottleSizeMl: item.bottleSizeMl ?? 750,
          cases: item.cases,
          singles: 0,
          /* sourceUnitPrice is per bottle in the purchase currency */
          costPerCase: Math.round((item.sourceUnitPrice ?? 0) * bottlesPerCase * 100) / 100,
          currency: (item.sourceCurrency ?? shipment.sourceCurrency ?? '').toUpperCase(),
          reserveCustomer: owner ? (reserveOf.get(owner) ?? null) : null,
        };
      }),
    });
  });

export default adminGetShipmentPreAdviceFile;
