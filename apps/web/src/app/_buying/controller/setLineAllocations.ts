import { TRPCError } from '@trpc/server';
import { z } from 'zod';

import { client } from '@/database/client';
import { adminProcedure } from '@/lib/trpc/procedures';

import advancePcoItem from '../data/advancePcoItem';
import loadPurchases from '../data/loadPurchases';
import recordBuyEvent from '../data/recordBuyEvent';
import releaseItemReservations from '../data/releaseItemReservations';
import reserveForAllocation from '../data/reserveForAllocation';
import allocationSchema from '../schemas/allocationSchema';
import assertBuyingReady from '../utils/assertBuyingReady';
import describeAllocation from '../utils/describeAllocation';
import purposes from '../utils/purposes';
import type { Purpose } from '../utils/purposes';

const sameTarget = (
  a: { purpose: string; distributorId?: string | null; pcoItemId?: string | null; soItemId?: string | null },
  b: { purpose: string; distributorId?: string | null; pcoItemId?: string | null; soItemId?: string | null },
) =>
  a.purpose === b.purpose &&
  (a.distributorId ?? null) === (b.distributorId ?? null) &&
  (a.pcoItemId ?? null) === (b.pcoItemId ?? null) &&
  (a.soItemId ?? null) === (b.soItemId ?? null);

/**
 * Say why a purchase line's bottles were bought, or change it
 *
 * Called twice from the screen: first without `confirm`, which changes
 * nothing and returns what would happen in plain words, then with `confirm`
 * once a person has read it. What happens depends on where the wine is:
 *
 * - Not landed: only the plan changes. Shipment lines already booked follow
 *   (held for consignment, for sale otherwise), and a linked PCO line shows
 *   it is covered.
 * - Landed at RAK: reservations follow the change (released from the old
 *   order, made for the new one) and a warehouse move is opened for anything
 *   that has to be moved or switched between held and for sale.
 * - Already picked for an order: refused. Those bottles have gone.
 */
const setLineAllocations = adminProcedure
  .input(
    z.object({
      lineId: z.string().uuid(),
      allocations: z.array(allocationSchema).max(20),
      reason: z.string().max(300).nullish(),
      confirm: z.boolean().default(false),
    }),
  )
  .mutation(async ({ input, ctx }) => {
    await assertBuyingReady();

    const [owner] = await client<{ purchaseId: string }[]>`
      SELECT purchase_id AS "purchaseId" FROM buy_purchase_lines WHERE id = ${input.lineId}
    `;
    if (!owner) throw new TRPCError({ code: 'NOT_FOUND', message: 'No such purchase line' });

    const [purchase] = await loadPurchases({ ids: [owner.purchaseId], includeCancelled: true });
    const line = purchase?.lines.find((l) => l.id === input.lineId);
    if (!purchase || !line) throw new TRPCError({ code: 'NOT_FOUND', message: 'No such purchase line' });
    if (purchase.cancelledAt) throw new TRPCError({ code: 'BAD_REQUEST', message: `${purchase.number} is cancelled.` });

    const total = input.allocations.reduce((sum, a) => sum + a.bottles, 0);
    if (total > line.bottles) {
      return { refused: `That is ${total} bottles; the line has ${line.bottles}.`, effects: [], saved: false };
    }

    for (const allocation of input.allocations) {
      if (purposes[allocation.purpose as Purpose].needsDistributor && !allocation.distributorId) {
        return { refused: `${purposes[allocation.purpose as Purpose].label} needs a distributor.`, effects: [], saved: false };
      }
    }

    const removed = line.allocations.filter((old) => !input.allocations.some((a) => sameTarget(a, old)));
    const added = input.allocations.filter((a) => !line.allocations.some((old) => sameTarget(a, old)));

    // Bottles already picked for an order cannot be bought for something else
    for (const old of removed) {
      const itemId = old.pcoItemId ?? old.soItemId;
      if (!itemId) continue;
      const [picked] = await client<{ orderNumber: string }[]>`
        SELECT order_number AS "orderNumber" FROM wms_stock_reservations
        WHERE order_item_id = ${itemId} AND status = 'picked' LIMIT 1
      `;
      if (picked) {
        return {
          refused: `Can't change: these bottles were already picked for ${picked.orderNumber}. Raise a return or credit instead.`,
          effects: [],
          saved: false,
        };
      }
    }

    const landed = line.landedBottles > 0;
    const effects: string[] = [];

    if (removed.length === 0 && added.length === 0) {
      effects.push('Bottle counts only. Nothing else changes.');
    } else if (!landed) {
      effects.push('Not landed yet, so only the plan changes. Nothing physical to do.');
      if (line.shipments.length) {
        effects.push(`${line.shipments.map((s) => s.shipmentNumber).join(', ')} and its Receiving instruction follow the new purpose.`);
      }
      for (const a of added.filter((x) => x.pcoItemId)) {
        effects.push(`${a.pcoNumber ?? 'The PCO'} shows these bottles as bought and coming.`);
      }
    } else {
      effects.push(`Already on the shelf at RAK (${line.landedBottles} bottles). On save the Index will:`);
      for (const old of removed) {
        if (old.pcoItemId || old.soItemId) effects.push(`Release the reservation for ${old.pcoNumber ?? old.soNumber}.`);
        if (old.purpose === 'consign') effects.push('Switch from held to for sale (warehouse move).');
      }
      for (const a of added) {
        if (a.pcoItemId || a.soItemId) effects.push(`Reserve for ${a.pcoNumber ?? a.soNumber}.`);
        if (a.purpose === 'consign') effects.push(`Switch to held, do not sell: consignment to ${a.distributorName}.`);
      }
      effects.push(
        `Open a warehouse move: ${removed.map((o) => describeAllocation(o)).join(', ') || 'untagged'} → ${added.map((a) => describeAllocation(a)).join(', ') || 'stock'}.`,
      );
    }

    if (!input.confirm) return { refused: null, effects, saved: false };

    await client.begin(async (tx) => {
      await tx`DELETE FROM buy_allocations WHERE line_id = ${line.id}`;
      for (const a of input.allocations) {
        await tx`
          INSERT INTO buy_allocations (
            line_id, bottles, purpose, distributor_id, distributor_name, pco_item_id, pco_id, pco_number,
            so_item_id, so_id, so_number, client_name, order_ref, note, created_by, applied_at
          ) VALUES (
            ${line.id}, ${a.bottles}, ${a.purpose}, ${a.distributorId ?? null}, ${a.distributorName ?? null},
            ${a.pcoItemId ?? null}, ${a.pcoId ?? null}, ${a.pcoNumber ?? null}, ${a.soItemId ?? null},
            ${a.soId ?? null}, ${a.soNumber ?? null}, ${a.clientName ?? null}, ${a.orderRef ?? null},
            ${a.note ?? null}, ${ctx.user.id},
            ${line.allocations.some((old) => sameTarget(a, old) && old.appliedAt) ? new Date().toISOString() : null}::timestamp
          )
        `;
      }

      /*
        Shipment lines not yet received follow the purpose: consignment
        arrives held, everything else for sale so goods-in can reserve it.
      */
      if (line.shipments.length) {
        const hold = input.allocations.length > 0 && input.allocations.every((a) => purposes[a.purpose as Purpose].holdOnArrival);
        await tx`
          UPDATE logistics_shipment_items SET not_for_sale = ${hold}
          WHERE id IN (SELECT shipment_item_id FROM buy_line_shipments WHERE line_id = ${line.id} AND received_bottles = 0)
        `;
      }
    });

    for (const a of added.filter((x) => x.pcoItemId)) {
      await advancePcoItem(a.pcoItemId as string, line.shipments.length ? 'in_transit_to_cc' : 'confirmed', {
        expectedAt: purchase.expectedAt,
        note: `Bought on ${purchase.number}`,
      });
    }

    if (landed) {
      for (const old of removed) {
        const itemId = old.pcoItemId ?? old.soItemId;
        if (itemId) await releaseItemReservations(itemId);
      }
      for (const a of added) {
        if (a.pcoItemId || a.soItemId) {
          await reserveForAllocation(
            {
              pcoItemId: a.pcoItemId ?? null,
              pcoId: a.pcoId ?? null,
              pcoNumber: a.pcoNumber ?? null,
              soItemId: a.soItemId ?? null,
              soId: a.soId ?? null,
              soNumber: a.soNumber ?? null,
            },
            { lwin18: line.lwin18, productName: line.productName, bottles: a.bottles },
            // Only the bottles this line landed, never another owner's row of the wine (audit F2)
            { lineId: line.id },
          );
        }
      }
      if (removed.length || added.length) {
        await client`
          INSERT INTO buy_moves (purchase_id, line_id, instruction)
          VALUES (
            ${purchase.id}, ${line.id},
            ${`${line.productName}${line.vintage ? ` ${line.vintage}` : ''}: ${removed.map((o) => describeAllocation(o)).join(', ') || 'untagged'} → ${input.allocations.map((a) => `${describeAllocation(a)} (${a.bottles})`).join(', ') || 'stock'}${added.some((a) => a.purpose === 'consign') ? '. Set held, do not sell' : removed.some((o) => o.purpose === 'consign') ? '. Set for sale' : ''}`}
          )
        `;
      }
    }

    const before = line.allocations.map((a) => `${describeAllocation(a)} (${a.bottles})`).join(', ') || 'no purpose';
    const after = input.allocations.map((a) => `${describeAllocation(a)} (${a.bottles})`).join(', ') || 'no purpose';
    await recordBuyEvent(
      purchase.id,
      `${line.productName}${line.vintage ? ` ${line.vintage}` : ''}: ${before} → ${after}${input.reason ? `, "${input.reason}"` : ''}`,
      ctx.user,
    );

    return { refused: null, effects, saved: true };
  });

export default setLineAllocations;
