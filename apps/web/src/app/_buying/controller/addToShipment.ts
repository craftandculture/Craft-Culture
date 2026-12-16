import { TRPCError } from '@trpc/server';
import { z } from 'zod';

import generateShipmentNumber from '@/app/_logistics/utils/generateShipmentNumber';
import priceShipmentInUsd from '@/app/_logistics/utils/priceShipmentInUsd';
import db, { client } from '@/database/client';
import { logisticsShipmentActivityLogs, logisticsShipmentItems, logisticsShipments } from '@/database/schema';
import { adminProcedure } from '@/lib/trpc/procedures';
import logger from '@/utils/logger';

import advancePcoItem from '../data/advancePcoItem';
import getCraftCultureOwner from '../data/getCraftCultureOwner';
import loadPurchases from '../data/loadPurchases';
import recordBuyEvent from '../data/recordBuyEvent';
import assertBuyingReady from '../utils/assertBuyingReady';
import describeAllocation from '../utils/describeAllocation';
import purposes from '../utils/purposes';
import type { Purpose } from '../utils/purposes';

/**
 * Put a purchase's lines on a shipment, new or existing
 *
 * Nothing is typed again: each line goes on as one shipment line per purpose
 * (consignment held, the rest for sale so goods-in can reserve it), owned by
 * C&C, priced as billed and converted to USD the same way an imported invoice
 * is. Each shipment line remembers the purchase line and purpose it came from,
 * which is what Receiving shows as "What to do".
 *
 * Without `confirm` nothing is written and the effects are returned.
 */
const addToShipment = adminProcedure
  .input(
    z.object({
      purchaseId: z.string().uuid(),
      lineIds: z.array(z.string().uuid()).optional(),
      /** An open shipment to add to, by its number (SHP-2026-0031); omit for a new one */
      shipmentNumber: z.string().trim().max(40).optional(),
      transportMode: z.enum(['sea_fcl', 'sea_lcl', 'air', 'road']).default('air'),
      originCountry: z.string().max(100).optional(),
      confirm: z.boolean().default(false),
    }),
  )
  .mutation(async ({ input, ctx }) => {
    await assertBuyingReady();

    const [purchase] = await loadPurchases({ ids: [input.purchaseId] });
    if (!purchase) throw new TRPCError({ code: 'NOT_FOUND', message: 'No such purchase' });

    const lines = purchase.lines.filter(
      (line) => (!input.lineIds || input.lineIds.includes(line.id)) && line.shippedBottles < line.bottles - line.shortBottles,
    );

    if (lines.length === 0) {
      return { refused: 'Every line is already on a shipment.', effects: [], shipmentNumber: null };
    }

    const owner = await getCraftCultureOwner();
    if (!owner) {
      return { refused: 'No Craft & Culture partner record found to receive the wine under.', effects: [], shipmentNumber: null };
    }

    let shipmentNumber: string | null = null;
    let shipmentId: string | undefined;
    if (input.shipmentNumber) {
      const [existing] = await client<{ id: string; number: string; status: string }[]>`
        SELECT id, shipment_number AS number, status FROM logistics_shipments
        WHERE upper(shipment_number) = upper(${input.shipmentNumber})
      `;
      if (!existing) {
        return { refused: `No shipment ${input.shipmentNumber}.`, effects: [], shipmentNumber: null };
      }
      shipmentId = existing.id;
      if (['delivered', 'cancelled'].includes(existing.status)) {
        return { refused: `${existing.number} is ${existing.status}; pick an open shipment.`, effects: [], shipmentNumber: null };
      }
      shipmentNumber = existing.number;
    }

    /* One shipment line per purpose, plus whatever is still untagged as stock */
    const shipped = await client<{ lineId: string; allocationId: string | null; bottles: number }[]>`
      SELECT line_id AS "lineId", allocation_id AS "allocationId", SUM(bottles)::int AS bottles
      FROM buy_line_shipments
      WHERE line_id = ANY(${lines.map((l) => l.id)}::uuid[])
      GROUP BY line_id, allocation_id
    `;
    const shippedFor = (lineId: string, allocationId: string | null) =>
      shipped.find((row) => row.lineId === lineId && row.allocationId === allocationId)?.bottles ?? 0;

    const parts = lines.flatMap((line) => [
      ...line.allocations.map((allocation) => ({
        line,
        allocation,
        bottles: allocation.bottles - shippedFor(line.id, allocation.id),
      })),
      { line, allocation: null, bottles: line.untagged - line.shortBottles - shippedFor(line.id, null) },
    ]).filter((part) => part.bottles > 0);

    if (parts.length === 0) {
      return { refused: 'Every bottle is already on a shipment.', effects: [], shipmentNumber: null };
    }

    const effects = [
      `${shipmentId ? `Add to ${shipmentNumber}` : `Create a new inbound shipment (${input.transportMode})`}: ${parts.length} lines, ${parts.reduce((s, p) => s + p.bottles, 0)} bottles, owned by ${owner.name}.`,
      ...parts.map(
        (p) =>
          `${p.line.productName}${p.line.vintage ? ` ${p.line.vintage}` : ''}: ${p.bottles} btl, ${p.allocation ? describeAllocation(p.allocation) : 'Stock (no purpose yet)'}${p.allocation && purposes[p.allocation.purpose as Purpose].holdOnArrival ? ', arrives held' : ''}`,
      ),
      ...(purchase.currency && purchase.currency !== 'USD' ? [`Priced in ${purchase.currency} as billed, converted to USD at today's rate (recorded on the shipment).`] : []),
    ];

    if (!input.confirm) return { refused: null, effects, shipmentNumber };

    if (!shipmentId) {
      shipmentNumber = await generateShipmentNumber();
      const [created] = await db
        .insert(logisticsShipments)
        .values({
          shipmentNumber,
          name: `${purchase.supplierName} · ${purchase.number}`.slice(0, 100),
          type: 'inbound',
          transportMode: input.transportMode,
          status: 'draft',
          partnerId: owner.id,
          originCountry: input.originCountry,
          destinationWarehouse: purchase.route === 'coterie' ? 'Coterie Vaults (UK)' : 'RAK Port',
          eta: purchase.expectedAt ? new Date(purchase.expectedAt) : undefined,
          internalNotes: `From ${purchase.number} (${purchase.supplierName}${purchase.invoiceNumber ? ` invoice ${purchase.invoiceNumber}` : ''})`,
          createdBy: ctx.user.id,
        })
        .returning({ id: logisticsShipments.id });
      if (!created) throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'The shipment was not created' });
      shipmentId = created.id;
      await db.insert(logisticsShipmentActivityLogs).values({
        shipmentId,
        userId: ctx.user.id,
        action: 'created',
        newStatus: 'draft',
        notes: `Shipment ${shipmentNumber} created from ${purchase.number}`,
      });
    }

    const [{ maxSort } = { maxSort: 0 }] = await client<{ maxSort: number }[]>`
      SELECT COALESCE(MAX(sort_order), 0)::int AS "maxSort" FROM logistics_shipment_items WHERE shipment_id = ${shipmentId}
    `;
    let sortOrder = maxSort;

    for (const part of parts) {
      const { line, allocation } = part;
      const pack = line.bottlesPerCase && part.bottles % line.bottlesPerCase === 0 ? line.bottlesPerCase : null;
      const unitPrice = line.unitPrice ?? (line.lineTotal && line.bottles ? line.lineTotal / line.bottles : null);
      const total = unitPrice != null ? Math.round(unitPrice * part.bottles * 100) / 100 : null;
      const currency = (purchase.currency ?? 'USD').toUpperCase();
      sortOrder += 1;

      const [item] = await db
        .insert(logisticsShipmentItems)
        .values({
          shipmentId,
          productName: line.productName,
          lwin: line.lwin18,
          producer: line.producer,
          vintage: line.vintage,
          cases: pack ? part.bottles / pack : 1,
          bottlesPerCase: pack ?? part.bottles,
          bottleSizeMl: line.bottleSizeMl,
          totalBottles: part.bottles,
          sourceCurrency: currency,
          sourceUnitPrice: unitPrice ?? undefined,
          sourceTotal: total ?? undefined,
          declaredValueUsd: currency === 'USD' ? total : null,
          productCostPerBottle: currency === 'USD' ? unitPrice : null,
          overrideOwnerId: owner.id,
          overrideOwnerName: owner.name,
          notForSale: allocation ? purposes[allocation.purpose as Purpose].holdOnArrival : false,
          notes: `${purchase.number}: ${allocation ? describeAllocation(allocation) : 'Stock'}`,
          sortOrder,
        })
        .returning({ id: logisticsShipmentItems.id });

      if (!item) continue;

      await client`
        INSERT INTO buy_line_shipments (line_id, allocation_id, shipment_id, shipment_item_id, bottles)
        VALUES (${line.id}, ${allocation?.id ?? null}, ${shipmentId}, ${item.id}, ${part.bottles})
      `;

      if (allocation?.pcoItemId) {
        await advancePcoItem(allocation.pcoItemId, 'in_transit_to_cc', {
          expectedAt: purchase.expectedAt,
          note: `Bought on ${purchase.number}, on ${shipmentNumber}`,
        });
      }
    }

    if ((purchase.currency ?? 'USD').toUpperCase() !== 'USD') {
      try {
        await priceShipmentInUsd(shipmentId, { currency: purchase.currency ?? undefined });
      } catch (error) {
        logger.warn('Buying: shipment could not be priced in USD', { shipmentId, error });
      }
    }

    await recordBuyEvent(
      purchase.id,
      `${parts.reduce((s, p) => s + p.bottles, 0)} bottles put on ${shipmentNumber}`,
      ctx.user,
    );

    return { refused: null, effects, shipmentNumber, shipmentId };
  });

export default addToShipment;
