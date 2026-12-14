import { z } from 'zod';

import tableReady from '@/app/_distribution/utils/tableReady';
import { client } from '@/database/client';
import { wmsOperatorProcedure } from '@/lib/trpc/procedures';

import describeAllocation from '../utils/describeAllocation';

/**
 * What to do with each line of a shipment when it arrives, from the purchase
 * it was bought on. Read by Receiving and the shipment page.
 *
 * @param shipmentId - The shipment
 */
const getShipmentInstructions = wmsOperatorProcedure
  .input(z.object({ shipmentId: z.string().uuid() }))
  .query(async ({ input }) => {
    if (!(await tableReady('buy_line_shipments'))) return [];

    const rows = await client<
      {
        shipmentItemId: string;
        number: string;
        bottles: number;
        received: number;
        purpose: string | null;
        distributorName: string | null;
        pcoNumber: string | null;
        soNumber: string | null;
        clientName: string | null;
        orderRef: string | null;
        appliedNote: string | null;
      }[]
    >`
      SELECT s.shipment_item_id AS "shipmentItemId", p.number, s.bottles, s.received_bottles AS received,
             a.purpose, a.distributor_name AS "distributorName", a.pco_number AS "pcoNumber",
             a.so_number AS "soNumber", a.client_name AS "clientName", a.order_ref AS "orderRef",
             a.applied_note AS "appliedNote"
      FROM buy_line_shipments s
      JOIN buy_purchase_lines l ON l.id = s.line_id
      JOIN buy_purchases p ON p.id = l.purchase_id
      LEFT JOIN buy_allocations a ON a.id = s.allocation_id
      WHERE s.shipment_id = ${input.shipmentId}
    `;

    return rows.map((row) => {
      const what = !row.purpose || row.purpose === 'stock'
        ? 'Stock: put away for sale'
        : row.purpose === 'consign'
          ? `Consign to ${row.distributorName}: hold, do not sell`
          : row.purpose === 'replenish'
            ? `Replenish ${row.distributorName}: stage for their next order`
            : row.pcoNumber || row.soNumber
              ? `Reserve ${row.bottles} for ${row.pcoNumber ?? row.soNumber}${row.clientName ? ` ${row.clientName}` : ''}`
              : `${describeAllocation({ ...row, purpose: row.purpose ?? 'stock' })}: no order yet, set aside`;

      return {
        shipmentItemId: row.shipmentItemId,
        purchaseNumber: row.number,
        purpose: row.purpose ?? 'stock',
        instruction: what,
        done: row.received >= row.bottles,
        doneNote: row.appliedNote,
      };
    });
  });

export default getShipmentInstructions;
