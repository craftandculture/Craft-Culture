import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';

import db from '@/database/client';
import {
  cellarMemberships,
  cellarUkHoldings,
  cellarUkMoveItems,
  cellarUkMoves,
  cellarUkRotations,
  logisticsShipmentItems,
  logisticsShipments,
  lwinWines,
  partners,
} from '@/database/schema';
import { staffAdminProcedure } from '@/lib/trpc/procedures';
import logger from '@/utils/logger';

import { OPEN_UK_MOVE_STATUSES } from '../constants/ukMoveStatuses';

/**
 * A cellar member's wine at LCB Burton, seen from an inbound shipment
 *
 * Feeds the shipment page's "UK cellar wine" panel: the moves already on this
 * shipment, and the member's LCB lines with whether each is free to add or
 * already on a move. Empty unless the shipment is inbound and its client holds
 * UK wine, so the panel stays out of the way on every other shipment.
 *
 * Never throws: before the UK tables exist the panel simply does not show.
 *
 * @example
 *   await trpcClient.cellar.admin.getShipmentUkWine.query({ shipmentId });
 */
const adminGetShipmentUkWine = staffAdminProcedure
  .input(z.object({ shipmentId: z.string().uuid() }))
  .query(async ({ input }) => {
    const empty = {
      member: null,
      holdings: [],
      moves: [],
      waiting: [] as { id: string; moveNumber: string; bottles: number }[],
      shipmentBottles: 0,
    };

    try {
      const [shipment] = await db
        .select({
          type: logisticsShipments.type,
          partnerId: logisticsShipments.partnerId,
          memberName: partners.businessName,
        })
        .from(logisticsShipments)
        .leftJoin(partners, eq(partners.id, logisticsShipments.partnerId))
        .where(eq(logisticsShipments.id, input.shipmentId))
        .limit(1);

      if (!shipment || shipment.type !== 'inbound' || !shipment.partnerId) return empty;

      const partnerId = shipment.partnerId;

      const [holdings, openItems, moves, membership, waiting, onShipment] = await Promise.all([
        db
          .select({
            id: cellarUkHoldings.id,
            rotation: cellarUkHoldings.rotation,
            line: cellarUkHoldings.line,
            lwin18: cellarUkHoldings.lwin18,
            brand: cellarUkHoldings.brand,
            description: cellarUkHoldings.description,
            vintage: cellarUkHoldings.vintage,
            bottlesPerCase: cellarUkHoldings.bottlesPerCase,
            bottleSizeLitres: cellarUkHoldings.bottleSizeLitres,
            cases: cellarUkHoldings.cases,
            singles: cellarUkHoldings.singles,
            totalBottles: cellarUkHoldings.totalBottles,
          })
          .from(cellarUkHoldings)
          .innerJoin(cellarUkRotations, eq(cellarUkHoldings.rotation, cellarUkRotations.rotation))
          .where(eq(cellarUkRotations.partnerId, partnerId))
          .orderBy(cellarUkHoldings.description, cellarUkHoldings.vintage),
        db
          .select({
            rotation: cellarUkMoveItems.rotation,
            line: cellarUkMoveItems.line,
            moveNumber: cellarUkMoves.moveNumber,
            status: cellarUkMoves.status,
          })
          .from(cellarUkMoveItems)
          .innerJoin(cellarUkMoves, eq(cellarUkMoves.id, cellarUkMoveItems.moveId))
          .where(and(eq(cellarUkMoves.partnerId, partnerId), inArray(cellarUkMoves.status, OPEN_UK_MOVE_STATUSES))),
        db
          .select({
            id: cellarUkMoves.id,
            moveNumber: cellarUkMoves.moveNumber,
            status: cellarUkMoves.status,
            memberName: partners.businessName,
          })
          .from(cellarUkMoves)
          .leftJoin(partners, eq(partners.id, cellarUkMoves.partnerId))
          .where(eq(cellarUkMoves.shipmentId, input.shipmentId)),
        db
          .select({ partnerId: cellarMemberships.partnerId })
          .from(cellarMemberships)
          .where(eq(cellarMemberships.partnerId, partnerId))
          .limit(1),
        /*
          The member's accepted moves not on any shipment yet. Their wine is
          "on a move", so it cannot be chosen below; the move itself has to be
          put on the shipment, and this is where staff are looking when the
          shipment was made by hand (SHP-2026-0040 / UKM-2026-0002).
        */
        db
          .select({
            id: cellarUkMoves.id,
            moveNumber: cellarUkMoves.moveNumber,
            /*
              Written out in full: drizzle drops the table name from columns
              inside a single-table select, so the correlated subquery
              compared the item's own id and summed nothing.
            */
            bottles: sql<number>`COALESCE((SELECT SUM(i.total_bottles) FROM cellar_uk_move_items i WHERE i.move_id = cellar_uk_moves.id), 0)::int`,
          })
          .from(cellarUkMoves)
          .where(
            and(
              eq(cellarUkMoves.partnerId, partnerId),
              eq(cellarUkMoves.status, 'accepted'),
              isNull(cellarUkMoves.shipmentId),
            ),
          ),
        // What the shipment already carries, to tell whether a move's wine was typed in
        db
          .select({
            bottles: sql<number>`COALESCE(SUM(${logisticsShipmentItems.totalBottles}), 0)::int`,
          })
          .from(logisticsShipmentItems)
          .where(eq(logisticsShipmentItems.shipmentId, input.shipmentId)),
      ]);

      const moveItems = moves.length
        ? await db
            .select()
            .from(cellarUkMoveItems)
            .where(inArray(cellarUkMoveItems.moveId, moves.map((move) => move.id)))
        : [];

      if (holdings.length === 0 && moves.length === 0 && membership.length === 0 && waiting.length === 0) return empty;

      const lwin7s = [
        ...new Set(holdings.map((row) => row.lwin18.slice(0, 7)).filter((code) => /^\d{7}$/.test(code))),
      ];

      const names = lwin7s.length
        ? await db
            .select({ lwin: lwinWines.lwin, displayName: lwinWines.displayName })
            .from(lwinWines)
            .where(inArray(lwinWines.lwin, lwin7s))
        : [];

      const nameByLwin = new Map(names.map((row) => [row.lwin, row.displayName]));
      const takenBy = new Map(openItems.map((item) => [`${item.rotation}:${item.line}`, item]));

      return {
        member: { id: partnerId, name: shipment.memberName },
        holdings: holdings.map((row) => ({
          ...row,
          name:
            nameByLwin.get(row.lwin18.slice(0, 7)) ??
            (row.brand && row.brand !== 'NA' ? row.brand : row.description) ??
            'Wine',
          onMove: takenBy.get(`${row.rotation}:${row.line}`) ?? null,
        })),
        moves: moves.map((move) => ({
          ...move,
          items: moveItems.filter((item) => item.moveId === move.id),
        })),
        waiting,
        shipmentBottles: onShipment[0]?.bottles ?? 0,
      };
    } catch (error) {
      logger.error('Could not read UK cellar wine for a shipment', { shipmentId: input.shipmentId, error });
      return empty;
    }
  });

export default adminGetShipmentUkWine;
