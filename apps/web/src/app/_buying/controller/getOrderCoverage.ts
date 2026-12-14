import { z } from 'zod';

import tableReady from '@/app/_distribution/utils/tableReady';
import { client } from '@/database/client';
import { teamProcedure } from '@/lib/trpc/procedures';

import loadPurchases from '../data/loadPurchases';

/**
 * Which purchases cover an order's lines, for the strip on a PCO or a Zoho
 * sales order: "Covered by PUR-0014 · Shipping · ETA 22 Dec" or "Not bought"
 *
 * @param pcoId - A private client order
 * @param soId - Or a Zoho sales order
 */
const getOrderCoverage = teamProcedure
  .input(z.object({ pcoId: z.string().uuid().optional(), soId: z.string().uuid().optional() }))
  .query(async ({ input }) => {
    if ((!input.pcoId && !input.soId) || !(await tableReady('buy_events'))) return { lines: [] };

    const links = await client<{ itemId: string; purchaseId: string; bottles: number }[]>`
      SELECT COALESCE(a.pco_item_id, a.so_item_id) AS "itemId", l.purchase_id AS "purchaseId", a.bottles
      FROM buy_allocations a
      JOIN buy_purchase_lines l ON l.id = a.line_id
      JOIN buy_purchases p ON p.id = l.purchase_id
      WHERE p.cancelled_at IS NULL
        AND (${input.pcoId ?? null}::uuid IS NOT NULL AND a.pco_id = ${input.pcoId ?? null}::uuid
          OR ${input.soId ?? null}::uuid IS NOT NULL AND a.so_id = ${input.soId ?? null}::uuid)
    `;

    const items = input.pcoId
      ? await client<{ id: string; name: string; waiting: boolean }[]>`
          SELECT id, product_name || COALESCE(' ' || vintage, '') AS name,
                 stock_status IN ('pending', 'confirmed', 'in_transit_to_cc') AS waiting
          FROM private_client_order_items WHERE order_id = ${input.pcoId}
        `
      : await client<{ id: string; name: string; waiting: boolean }[]>`
          SELECT i.id, i.name, COALESCE(i.quantity_picked, 0) = 0 AND NOT EXISTS (
            SELECT 1 FROM wms_stock_reservations r WHERE r.order_item_id = i.id AND r.status IN ('active', 'picked')
          ) AS waiting
          FROM zoho_sales_order_items i WHERE i.sales_order_id = ${input.soId ?? null}::uuid
        `;

    const purchases = links.length ? await loadPurchases({ ids: [...new Set(links.map((l) => l.purchaseId))] }) : [];

    return {
      lines: items
        .map((item) => {
          const covering = links
            .filter((l) => l.itemId === item.id)
            .map((l) => {
              const p = purchases.find((x) => x.id === l.purchaseId);
              return {
                number: p?.number ?? '',
                bottles: l.bottles,
                status: p?.status ?? 'bought',
                expectedAt: p?.expectedAt ?? null,
                shipments: [...new Set(p?.lines.flatMap((x) => x.shipments.map((s) => s.shipmentNumber)) ?? [])],
              };
            });
          return { itemId: item.id, name: item.name, waiting: item.waiting, covering };
        })
        .filter((line) => line.covering.length > 0 || line.waiting),
    };
  });

export default getOrderCoverage;
