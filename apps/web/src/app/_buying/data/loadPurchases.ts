import { readZohoSync } from '@/app/_logistics/utils/zohoSyncLog';
import { client } from '@/database/client';

export interface LoadedAllocation {
  id: string;
  lineId: string;
  bottles: number;
  purpose: string;
  distributorId: string | null;
  distributorName: string | null;
  pcoItemId: string | null;
  pcoId: string | null;
  pcoNumber: string | null;
  soItemId: string | null;
  soId: string | null;
  soNumber: string | null;
  clientName: string | null;
  orderRef: string | null;
  note: string | null;
  appliedAt: Date | null;
  appliedNote: string | null;
}

export interface LoadedLine {
  id: string;
  purchaseId: string;
  sortOrder: number;
  productName: string;
  producer: string | null;
  vintage: number | null;
  lwin18: string | null;
  bottleSizeMl: number;
  bottlesPerCase: number | null;
  bottles: number;
  unitPrice: number | null;
  lineTotal: number | null;
  coterieBottles: number;
  landedBottles: number;
  shortBottles: number;
  shippedBottles: number;
  shipments: { shipmentId: string; shipmentNumber: string; bottles: number }[];
  /**
   * Its Zoho item exists: the shipment line reached Zoho on the shipment's
   * last Sync to Zoho, or the wine has been received (goods-in creates the
   * item). Until then a sales order cannot be raised for it.
   */
  zohoReady: boolean;
  allocations: LoadedAllocation[];
  untagged: number;
  status: 'bought' | 'at_coterie' | 'shipping' | 'landed';
}

export interface LoadedPurchase {
  id: string;
  number: string;
  supplierName: string;
  supplierPartnerId: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  currency: string | null;
  invoiceTotal: number | null;
  documentUrl: string | null;
  documentName: string | null;
  route: 'coterie' | 'direct_rak';
  expectedAt: string | null;
  whyNote: string | null;
  warnings: string[];
  zohoBillId: string | null;
  zohoBillNumber: string | null;
  /** A "pending" bill claim older than ten minutes: its request died, and createZohoBill will take it over */
  zohoBillStale: boolean;
  cancelledAt: Date | null;
  createdAt: Date;
  createdByName: string | null;
  lines: LoadedLine[];
  bottles: number;
  landedBottles: number;
  untagged: number;
  openMoves: number;
  status: 'bought' | 'at_coterie' | 'shipping' | 'landed' | 'cancelled';
  overdue: boolean;
}

/**
 * Purchases with their lines, allocations and shipments, with each line's
 * status worked out from what has actually happened to it
 *
 * @param options.ids - Only these purchases (omit for every one)
 * @param options.includeCancelled - Keep cancelled purchases
 * @returns The purchases, newest first
 */
const loadPurchases = async (options: { ids?: string[]; includeCancelled?: boolean } = {}) => {
  const ids = options.ids ?? null;

  const purchases = await client<(Omit<LoadedPurchase, 'lines' | 'bottles' | 'landedBottles' | 'untagged' | 'openMoves' | 'status' | 'overdue'>)[]>`
    SELECT p.id, p.number, p.supplier_name AS "supplierName", p.supplier_partner_id AS "supplierPartnerId",
           p.invoice_number AS "invoiceNumber", to_char(p.invoice_date, 'YYYY-MM-DD') AS "invoiceDate",
           p.currency, p.invoice_total AS "invoiceTotal", p.document_url AS "documentUrl",
           p.document_name AS "documentName", p.route, to_char(p.expected_at, 'YYYY-MM-DD') AS "expectedAt",
           p.why_note AS "whyNote", p.warnings, p.zoho_bill_id AS "zohoBillId",
           p.zoho_bill_number AS "zohoBillNumber",
           (p.zoho_bill_id = 'pending' AND p.updated_at < now() - interval '10 minutes') IS TRUE AS "zohoBillStale",
           p.cancelled_at AS "cancelledAt", p.created_at AS "createdAt",
           u.name AS "createdByName"
    FROM buy_purchases p
    LEFT JOIN users u ON u.id = p.created_by
    WHERE (${ids}::uuid[] IS NULL OR p.id = ANY(${ids}::uuid[]))
      AND (${options.includeCancelled ?? false} OR p.cancelled_at IS NULL)
    ORDER BY p.created_at DESC
  `;

  if (purchases.length === 0) return [] as LoadedPurchase[];

  const purchaseIds = purchases.map((p) => p.id);

  const [lines, allocations, shipments, moves] = await Promise.all([
    client<Omit<LoadedLine, 'shippedBottles' | 'shipments' | 'zohoReady' | 'allocations' | 'untagged' | 'status'>[]>`
      SELECT id, purchase_id AS "purchaseId", sort_order AS "sortOrder", product_name AS "productName",
             producer, vintage, lwin18, bottle_size_ml AS "bottleSizeMl", bottles_per_case AS "bottlesPerCase",
             bottles, unit_price AS "unitPrice", line_total AS "lineTotal", coterie_bottles AS "coterieBottles",
             landed_bottles AS "landedBottles", short_bottles AS "shortBottles"
      FROM buy_purchase_lines
      WHERE purchase_id = ANY(${purchaseIds}::uuid[])
      ORDER BY sort_order
    `,
    client<LoadedAllocation[]>`
      SELECT a.id, a.line_id AS "lineId", a.bottles, a.purpose, a.distributor_id AS "distributorId",
             a.distributor_name AS "distributorName", a.pco_item_id AS "pcoItemId", a.pco_id AS "pcoId",
             a.pco_number AS "pcoNumber", a.so_item_id AS "soItemId", a.so_id AS "soId", a.so_number AS "soNumber",
             a.client_name AS "clientName", a.order_ref AS "orderRef", a.note, a.applied_at AS "appliedAt",
             a.applied_note AS "appliedNote"
      FROM buy_allocations a
      JOIN buy_purchase_lines l ON l.id = a.line_id
      WHERE l.purchase_id = ANY(${purchaseIds}::uuid[])
      ORDER BY a.created_at
    `,
    client<{ lineId: string; shipmentId: string; shipmentNumber: string; bottles: number; itemIds: string[] }[]>`
      SELECT s.line_id AS "lineId", s.shipment_id AS "shipmentId", ls.shipment_number AS "shipmentNumber",
             SUM(s.bottles)::int AS bottles, array_agg(s.shipment_item_id::text) AS "itemIds"
      FROM buy_line_shipments s
      JOIN buy_purchase_lines l ON l.id = s.line_id
      JOIN logistics_shipments ls ON ls.id = s.shipment_id
      WHERE l.purchase_id = ANY(${purchaseIds}::uuid[])
      GROUP BY s.line_id, s.shipment_id, ls.shipment_number
    `,
    client<{ purchaseId: string; open: number }[]>`
      SELECT purchase_id AS "purchaseId", COUNT(*)::int AS open
      FROM buy_moves
      WHERE purchase_id = ANY(${purchaseIds}::uuid[]) AND done_at IS NULL
      GROUP BY purchase_id
    `,
  ]);

  /* Shipment lines that reached Zoho on their shipment's latest Sync to Zoho */
  const shipmentIds = [...new Set(shipments.map((s) => s.shipmentId))];
  const syncs = shipmentIds.length
    ? await client<{ metadata: unknown }[]>`
        SELECT DISTINCT ON (shipment_id) metadata
        FROM logistics_shipment_activity_logs
        WHERE shipment_id = ANY(${shipmentIds}::uuid[]) AND action = 'zoho_sync'
        ORDER BY shipment_id, created_at DESC
      `
    : [];
  const inZoho = new Set(
    syncs.flatMap((row) => {
      const record = readZohoSync('zoho_sync', row.metadata);
      return (record?.lines ?? [])
        .filter((l) => l.status === 'created' || l.status === 'updated' || l.status === 'exists')
        .map((l) => l.itemId);
    }),
  );

  const today = new Date().toISOString().slice(0, 10);

  return purchases.map((purchase) => {
    const own = lines
      .filter((line) => line.purchaseId === purchase.id)
      .map((line) => {
        const lineAllocations = allocations.filter((a) => a.lineId === line.id);
        const lineShipments = shipments.filter((s) => s.lineId === line.id);
        const shippedBottles = lineShipments.reduce((sum, s) => sum + s.bottles, 0);
        const tagged = lineAllocations.reduce((sum, a) => sum + a.bottles, 0);
        const done = line.landedBottles + line.shortBottles;
        const status: LoadedLine['status'] =
          done >= line.bottles ? 'landed' : shippedBottles > 0 ? 'shipping' : line.coterieBottles > 0 ? 'at_coterie' : 'bought';

        return {
          ...line,
          shippedBottles,
          shipments: lineShipments.map(({ shipmentId, shipmentNumber, bottles }) => ({ shipmentId, shipmentNumber, bottles })),
          zohoReady:
            line.landedBottles > 0 || lineShipments.some((s) => (s.itemIds ?? []).some((id) => inZoho.has(id))),
          allocations: lineAllocations,
          untagged: Math.max(0, line.bottles - tagged),
          status,
        };
      });

    const statuses = new Set(own.map((line) => line.status));
    const status: LoadedPurchase['status'] = purchase.cancelledAt
      ? 'cancelled'
      : own.length > 0 && own.every((line) => line.status === 'landed')
        ? 'landed'
        : statuses.has('shipping') || statuses.has('landed')
          ? 'shipping'
          : statuses.has('at_coterie')
            ? 'at_coterie'
            : 'bought';

    return {
      ...purchase,
      warnings: Array.isArray(purchase.warnings) ? purchase.warnings : [],
      lines: own,
      bottles: own.reduce((sum, line) => sum + line.bottles, 0),
      landedBottles: own.reduce((sum, line) => sum + line.landedBottles, 0),
      untagged: own.reduce((sum, line) => sum + line.untagged, 0),
      openMoves: moves.find((m) => m.purchaseId === purchase.id)?.open ?? 0,
      status,
      overdue: status !== 'landed' && status !== 'cancelled' && !!purchase.expectedAt && purchase.expectedAt < today,
    } satisfies LoadedPurchase;
  });
};

export default loadPurchases;
