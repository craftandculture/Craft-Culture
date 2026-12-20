import getOutletReorderList from '@/app/_distribution/data/getOutletReorderList';
import canSendReorderLine from '@/app/_distribution/utils/canSendReorderLine';
import parseSkuPack from '@/app/_wms/utils/parseSkuPack';
import { client } from '@/database/client';
import logger from '@/utils/logger';

import getDistributors from './getDistributors';
import wineKeyOf from '../utils/wineKeyOf';

export interface DemandRow {
  /** Stable id: the order line, or the outlet and wine for a reorder line */
  id: string;
  purpose: 'private_client' | 'preorder' | 'replenish';
  key: string;
  wine: string;
  /** Bottles the order is still waiting for, before anything bought is counted */
  bottles: number;
  /** Bottles already on open purchases against it */
  covered: number;
  pcoItemId: string | null;
  pcoId: string | null;
  pcoNumber: string | null;
  soItemId: string | null;
  soId: string | null;
  soNumber: string | null;
  clientName: string | null;
  distributorId: string | null;
  distributorName: string | null;
}

/**
 * Open orders waiting for wine we have not got, offered as links when a
 * purchase line is the same wine (never shown as a list of its own: Kevin,
 * 14 Dec 2026, most open orders are already being supplied another way)
 *
 * - Private client: PCO lines still pending stock, not supplied by the partner,
 *   that stock on our shelves or inbound cannot cover.
 * - Pre-order: Zoho sales order lines with nothing reserved or picked, that
 *   stock on our shelves or inbound cannot cover.
 * - Replenish: the reorder watch's "to source" lines (nobody holds the wine).
 *
 * Each row also says how many bottles open purchases already cover, so the
 * same need is never bought twice.
 *
 * @returns The open demand rows
 */
const getOpenDemand = async () => {
  const [pcoRows, soRows, covered, distributors] = await Promise.all([
    client<
      {
        itemId: string;
        orderId: string;
        orderNumber: string;
        clientName: string;
        distributorId: string | null;
        distributorName: string | null;
        productName: string;
        vintage: string | null;
        lwin: string | null;
        bottles: number;
      }[]
    >`
      SELECT i.id AS "itemId", o.id AS "orderId", o.order_number AS "orderNumber",
             o.client_name AS "clientName", o.distributor_id AS "distributorId",
             d.business_name AS "distributorName", i.product_name AS "productName",
             i.vintage, i.lwin, i.quantity * GREATEST(COALESCE(i.case_config, 1), 1) AS bottles
      FROM private_client_order_items i
      JOIN private_client_orders o ON o.id = i.order_id
      LEFT JOIN partners d ON d.id = o.distributor_id
      WHERE o.status NOT IN ('draft', 'cancelled', 'delivered', 'with_distributor', 'out_for_delivery', 'stock_in_transit')
        AND i.stock_status IN ('pending', 'confirmed')
        AND i.source NOT IN ('partner_local', 'partner_airfreight')
        AND i.lwin IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM wms_stock_reservations r
          WHERE r.order_item_id = i.id AND r.status IN ('active', 'picked')
        )
      ORDER BY o.created_at
    `,
    client<
      {
        itemId: string;
        orderId: string;
        orderNumber: string;
        customerName: string;
        name: string;
        sku: string | null;
        lwin18: string | null;
        quantity: number;
      }[]
    >`
      SELECT i.id AS "itemId", o.id AS "orderId", o.salesorder_number AS "orderNumber",
             o.customer_name AS "customerName", i.name, i.sku, i.lwin18, i.quantity
      FROM zoho_sales_order_items i
      JOIN zoho_sales_orders o ON o.id = i.sales_order_id
      WHERE o.status IN ('synced', 'approved')
        -- An order raised from a PCO is the same demand as the PCO, counted there
        AND o.private_client_order_id IS NULL
        AND COALESCE(i.quantity_picked, 0) = 0
        AND COALESCE(i.lwin18, i.sku) IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM wms_stock_reservations r
          WHERE r.order_item_id = i.id AND r.status IN ('active', 'picked')
        )
      ORDER BY o.order_date
    `,
    client<{ pcoItemId: string | null; soItemId: string | null; distributorId: string | null; lwin18: string | null; vintage: number | null; purpose: string; bottles: number }[]>`
      SELECT a.pco_item_id AS "pcoItemId", a.so_item_id AS "soItemId", a.distributor_id AS "distributorId",
             l.lwin18, l.vintage, a.purpose, a.bottles
      FROM buy_allocations a
      JOIN buy_purchase_lines l ON l.id = a.line_id
      JOIN buy_purchases p ON p.id = l.purchase_id
      WHERE p.cancelled_at IS NULL AND l.landed_bottles < l.bottles
    `,
    getDistributors(),
  ]);

  /*
    Bottles already on our shelves, free to sell, by wine. An order line we can
    fill from these is not waiting for a purchase, it is waiting for release,
    so it is not demand here. Shared out oldest order first.
  */
  const onShelf = await client<{ lwin18: string; bottles: number }[]>`
    SELECT s.lwin18, SUM(s.available_cases * GREATEST(COALESCE(s.case_config, 1), 1))::int AS bottles
    FROM wms_stock s
    LEFT JOIN wms_locations loc ON loc.id = s.location_id
    WHERE s.available_cases > 0 AND NOT s.not_for_sale AND COALESCE(loc.location_type::text, '') <> 'consignment'
    GROUP BY s.lwin18
  `;
  /* Wine already on an inbound shipment is coming, so it is supply too */
  const inbound = await client<{ lwin18: string; bottles: number }[]>`
    SELECT si.lwin AS lwin18, SUM(COALESCE(NULLIF(si.total_bottles, 0), si.cases * GREATEST(COALESCE(si.bottles_per_case, 1), 1)))::int AS bottles
    FROM logistics_shipment_items si
    JOIN logistics_shipments sh ON sh.id = si.shipment_id
    WHERE sh.type = 'inbound'
      AND sh.status IN ('draft', 'booked', 'picked_up', 'in_transit', 'arrived_port', 'customs_clearance', 'cleared', 'at_warehouse')
      AND si.lwin IS NOT NULL
      -- Held for its owner on arrival is not supply for anyone else's order
      AND COALESCE(si.not_for_sale, sh.not_for_sale, false) = false
    GROUP BY si.lwin
  `;
  const free = new Map<string, number>();
  for (const row of [...onShelf, ...inbound]) {
    const key = wineKeyOf(row.lwin18);
    if (key) free.set(key, (free.get(key) ?? 0) + row.bottles);
  }
  const takeFromShelf = (key: string, bottles: number) => {
    const have = free.get(key) ?? 0;
    const take = Math.min(have, bottles);
    free.set(key, have - take);
    return bottles - take;
  };

  const byPco = new Map<string, number>();
  const bySo = new Map<string, number>();
  const byReorder = new Map<string, number>();

  for (const row of covered) {
    if (row.pcoItemId) byPco.set(row.pcoItemId, (byPco.get(row.pcoItemId) ?? 0) + row.bottles);
    if (row.soItemId) bySo.set(row.soItemId, (bySo.get(row.soItemId) ?? 0) + row.bottles);
    if (row.purpose === 'replenish') {
      const key = `${row.distributorId}|${wineKeyOf(row.lwin18, row.vintage)}`;
      byReorder.set(key, (byReorder.get(key) ?? 0) + row.bottles);
    }
  }

  const demand: DemandRow[] = [];

  for (const row of pcoRows) {
    const key = wineKeyOf(row.lwin, row.vintage);
    if (!key) continue;
    const short = takeFromShelf(key, Number(row.bottles));
    if (short <= 0) continue;
    demand.push({
      id: `pco:${row.itemId}`,
      purpose: 'private_client',
      key,
      wine: `${row.productName}${row.vintage && !row.productName.includes(row.vintage) ? ` ${row.vintage}` : ''}`,
      bottles: short,
      covered: byPco.get(row.itemId) ?? 0,
      pcoItemId: row.itemId,
      pcoId: row.orderId,
      pcoNumber: row.orderNumber,
      soItemId: null,
      soId: null,
      soNumber: null,
      clientName: row.clientName,
      distributorId: row.distributorId,
      distributorName: row.distributorName,
    });
  }

  const distributorOf = (name: string) => {
    const lower = name.toLowerCase();
    return (
      distributors.find((d) =>
        [d.name, d.legalName].some((n) => lower.includes(n.toLowerCase()) || n.toLowerCase().includes(lower)),
      ) ?? null
    );
  };

  for (const row of soRows) {
    const code = row.lwin18 ?? row.sku;
    const key = wineKeyOf(code);
    if (!key) continue;
    const pack = parseSkuPack(code)?.pack ?? 1;
    const short = takeFromShelf(key, row.quantity * pack);
    if (short <= 0) continue;
    const distributor = distributorOf(row.customerName);
    demand.push({
      id: `so:${row.itemId}`,
      purpose: 'preorder',
      key,
      wine: row.name,
      bottles: short,
      covered: bySo.get(row.itemId) ?? 0,
      pcoItemId: null,
      pcoId: null,
      pcoNumber: null,
      soItemId: row.itemId,
      soId: row.orderId,
      soNumber: row.orderNumber,
      clientName: distributor ? null : row.customerName,
      distributorId: distributor?.id ?? null,
      distributorName: distributor?.name ?? row.customerName,
    });
  }

  /*
    The reorder watch is read live from each distributor's stock feed. A feed
    that is down must not take the Buying page with it, so it is skipped and
    logged.
  */
  try {
    const outlets = await client<{ id: string; name: string }[]>`
      SELECT id, name FROM cons_outlets WHERE is_active AND connector = 'api'
    `;

    for (const outlet of outlets) {
      const { lines } = await getOutletReorderList(outlet.id);
      const distributor = distributorOf(outlet.name);

      for (const line of lines.filter((l) => !canSendReorderLine(l))) {
        const key = wineKeyOf(line.lwin18);
        if (!key) continue;
        const reorderKey = `${distributor?.id ?? null}|${key}`;
        demand.push({
          id: `reorder:${outlet.id}:${line.lwin18}`,
          purpose: 'replenish',
          key,
          wine: line.wine,
          bottles: line.suggestBottles,
          covered: byReorder.get(reorderKey) ?? 0,
          pcoItemId: null,
          pcoId: null,
          pcoNumber: null,
          soItemId: null,
          soId: null,
          soNumber: null,
          clientName: null,
          distributorId: distributor?.id ?? null,
          distributorName: distributor?.name ?? outlet.name,
        });
      }
    }
  } catch (error) {
    logger.warn('Buying: reorder watch could not be read, replenish demand left out', {
      error: error instanceof Error ? error.message : String(error),
    });
  }

  return demand;
};

export default getOpenDemand;
