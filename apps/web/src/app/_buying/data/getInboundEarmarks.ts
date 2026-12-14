import tableReady from '@/app/_distribution/utils/tableReady';
import { client } from '@/database/client';

import describeAllocation from '../utils/describeAllocation';

/**
 * Bottles on inbound shipments that were bought for someone, by shipment
 * line, so Stock Explorer can say they are not free to sell
 *
 * Stock (no purpose) is left out: that is what is free. Returns nothing,
 * rather than failing, before the buying tables exist.
 *
 * @param shipmentIds - Inbound shipments being shown
 * @returns Per shipment and LWIN: the purposes and bottles
 */
const getInboundEarmarks = async (shipmentIds: string[]) => {
  if (shipmentIds.length === 0 || !(await tableReady('buy_line_shipments'))) return [];

  const rows = await client<
    {
      shipmentId: string;
      lwin: string | null;
      productName: string;
      bottles: number;
      purpose: string;
      distributorName: string | null;
      pcoNumber: string | null;
      soNumber: string | null;
      clientName: string | null;
      number: string;
    }[]
  >`
    SELECT s.shipment_id AS "shipmentId", si.lwin, si.product_name AS "productName",
           (s.bottles - s.received_bottles) AS bottles, a.purpose, a.distributor_name AS "distributorName",
           a.pco_number AS "pcoNumber", a.so_number AS "soNumber", a.client_name AS "clientName", p.number
    FROM buy_line_shipments s
    JOIN buy_allocations a ON a.id = s.allocation_id
    JOIN buy_purchase_lines l ON l.id = s.line_id
    JOIN buy_purchases p ON p.id = l.purchase_id
    JOIN logistics_shipment_items si ON si.id = s.shipment_item_id
    WHERE s.shipment_id = ANY(${shipmentIds}::uuid[]) AND a.purpose <> 'stock' AND s.bottles > s.received_bottles
  `;

  return rows.map((row) => ({
    shipmentId: row.shipmentId,
    lwin: row.lwin,
    productName: row.productName,
    bottles: row.bottles,
    label: `${describeAllocation({ ...row, orderRef: null })} (${row.number})`,
  }));
};

export default getInboundEarmarks;
