import tableReady from '@/app/_distribution/utils/tableReady';
import postWarehouseSlack from '@/app/_wms/utils/postWarehouseSlack';
import { client } from '@/database/client';
import logger from '@/utils/logger';

import advancePcoItem from './advancePcoItem';
import recordBuyEvent from './recordBuyEvent';
import reserveForAllocation from './reserveForAllocation';
import describeAllocation from '../utils/describeAllocation';

/**
 * Do what each purchase said when its wine is received at RAK
 *
 * Called by goods-in after the stock is written. For each received shipment
 * line that came from a purchase: count the bottles as landed, reserve them
 * for the PCO or pre-order they were bought for, move the PCO line to "at C&C
 * bonded", and tell the warehouse in one Slack message what landed and what
 * was done. A purpose that names a client with no order yet opens a move for
 * someone to raise it. Never fails the receipt: everything is caught and
 * logged, and a reservation that failed is also returned, so the receipt can
 * say so.
 *
 * @param shipmentId - The shipment received
 * @param received - The lines received, in cases, with their pack
 * @param user - Who received it
 * @returns The order reservations that failed, for the receipt to report
 */
const landShipmentItems = async (
  shipmentId: string,
  received: { shipmentItemId: string; cases: number; bottlesPerCase: number }[],
  user: { id: string; name?: string | null },
) => {
  const reservationFailures: {
    shipmentItemId: string;
    orderNumber: string | null;
    wine: string;
    reason: string;
  }[] = [];

  try {
    if (!(await tableReady('buy_events')) || received.length === 0) return { reservationFailures };

    const links = await client<
      {
        shipmentItemId: string;
        lineId: string;
        purchaseId: string;
        number: string;
        shipmentNumber: string;
        productName: string;
        vintage: number | null;
        lwin18: string | null;
        allocationId: string | null;
        purpose: string | null;
        distributorName: string | null;
        pcoItemId: string | null;
        pcoId: string | null;
        pcoNumber: string | null;
        soItemId: string | null;
        soId: string | null;
        soNumber: string | null;
        clientName: string | null;
        orderRef: string | null;
      }[]
    >`
      SELECT s.shipment_item_id AS "shipmentItemId", l.id AS "lineId", p.id AS "purchaseId", p.number,
             ls.shipment_number AS "shipmentNumber", l.product_name AS "productName", l.vintage, l.lwin18,
             a.id AS "allocationId", a.purpose, a.distributor_name AS "distributorName",
             a.pco_item_id AS "pcoItemId", a.pco_id AS "pcoId", a.pco_number AS "pcoNumber",
             a.so_item_id AS "soItemId", a.so_id AS "soId", a.so_number AS "soNumber",
             a.client_name AS "clientName", a.order_ref AS "orderRef"
      FROM buy_line_shipments s
      JOIN buy_purchase_lines l ON l.id = s.line_id
      JOIN buy_purchases p ON p.id = l.purchase_id
      JOIN logistics_shipments ls ON ls.id = s.shipment_id
      LEFT JOIN buy_allocations a ON a.id = s.allocation_id
      WHERE s.shipment_id = ${shipmentId}
        AND s.shipment_item_id = ANY(${received.map((r) => r.shipmentItemId)}::uuid[])
    `;

    if (links.length === 0) return { reservationFailures };

    const said: string[] = [];
    const purchases = new Map<string, string[]>();

    for (const link of links) {
      const got = received.find((r) => r.shipmentItemId === link.shipmentItemId);
      if (!got || got.cases <= 0) continue;
      const bottles = got.cases * Math.max(got.bottlesPerCase, 1);
      const wine = `${link.productName}${link.vintage ? ` ${link.vintage}` : ''}`;

      await client`
        UPDATE buy_line_shipments SET received_bottles = received_bottles + ${bottles}
        WHERE shipment_item_id = ${link.shipmentItemId}
      `;
      await client`
        UPDATE buy_purchase_lines SET landed_bottles = LEAST(landed_bottles + ${bottles}, bottles)
        WHERE id = ${link.lineId}
      `;

      let done = link.purpose
        ? describeAllocation({ purpose: link.purpose, bottles, distributorName: link.distributorName, pcoNumber: link.pcoNumber, soNumber: link.soNumber, clientName: link.clientName, orderRef: link.orderRef })
        : 'Stock, for sale';

      if (link.pcoItemId || link.soItemId) {
        // The bottles this purchase landed, for its owner: never another owner's row of the wine (audit F2)
        const orderNumber = link.pcoNumber ?? link.soNumber;
        /*
          A failed reservation (a deadlock, a dropped connection) is reported,
          not swallowed: the warehouse message and the purchase history say
          the order was not reserved, and the receipt returns it.
        */
        const result = await reserveForAllocation(
          link,
          { lwin18: link.lwin18, productName: link.productName, bottles },
          { lineId: link.lineId, shipmentId },
        ).catch((error: unknown) => {
          const reason = `the reservation failed (${error instanceof Error ? error.message : String(error)}), reserve it by hand`;
          logger.error('Buying: reserving landed stock for its order failed', {
            shipmentId,
            shipmentItemId: link.shipmentItemId,
            order: orderNumber,
            error: error instanceof Error ? error.message : String(error),
          });
          return { reserved: 0, reason, failed: true as const };
        });
        if ('failed' in result) {
          reservationFailures.push({ shipmentItemId: link.shipmentItemId, orderNumber, wine, reason: result.reason });
        }
        done = result.reserved
          ? `reserved ${result.reserved} cs for ${orderNumber}${link.clientName ? ` (${link.clientName})` : ''}`
          : `NOT reserved for ${orderNumber}: ${result.reason}`;
        if (link.pcoItemId) {
          await advancePcoItem(link.pcoItemId, 'at_cc_bonded', { note: `Landed on ${link.shipmentNumber} (${link.number})` });
        }
      } else if (link.purpose === 'consign') {
        done = `held for ${link.distributorName ?? 'distributor'} consignment, do not sell`;
      } else if (link.purpose === 'private_client' || link.purpose === 'preorder') {
        done = `${describeAllocation({ purpose: link.purpose, bottles, clientName: link.clientName, distributorName: link.distributorName, orderRef: link.orderRef })}: no order in the Index yet, raise it and reserve`;
        await client`
          INSERT INTO buy_moves (purchase_id, line_id, instruction)
          VALUES (${link.purchaseId}, ${link.lineId}, ${`${wine}: ${bottles} btl landed for ${link.clientName ?? link.distributorName ?? 'a client'} with no order on file. Raise the order and reserve them.`})
        `;
      }

      if (link.allocationId) {
        await client`UPDATE buy_allocations SET applied_at = now(), applied_note = ${done} WHERE id = ${link.allocationId}`;
      }

      said.push(`• ${bottles} × ${wine}: ${done}`);
      purchases.set(link.purchaseId, [...(purchases.get(link.purchaseId) ?? []), `${bottles} × ${wine}: ${done}`]);
    }

    for (const [purchaseId, lines] of purchases) {
      await recordBuyEvent(purchaseId, `Landed on ${links[0]?.shipmentNumber}: ${lines.join('; ')}`, user);
    }

    if (said.length) {
      const numbers = [...new Set(links.map((l) => l.number))].join(', ');
      await postWarehouseSlack(`📦 ${links[0]?.shipmentNumber} landed (${numbers}). What to do with it:\n${said.join('\n')}`);
    }
  } catch (error) {
    logger.error('Buying: landing the purchase lines failed (the receipt itself stands)', {
      shipmentId,
      error: error instanceof Error ? error.message : String(error),
    });
  }

  return { reservationFailures };
};

export default landShipmentItems;
