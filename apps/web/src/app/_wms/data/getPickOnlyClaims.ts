import tableReady from '@/app/_distribution/utils/tableReady';
import { client } from '@/database/client';

export type PickOnlyClaim = 'this_order' | 'other_order' | 'unclaimed';

/** One order as far as the links can tell: its ids, linked twins, PCO numbers and SO references */
interface OrderGroup {
  ids: Set<string>;
  pcoIds: Set<string>;
  soIds: Set<string>;
  pcoNumbers: Set<string>;
  soRefs: Set<string>;
}

const emptyGroup = (): OrderGroup => ({
  ids: new Set(),
  pcoIds: new Set(),
  soIds: new Set(),
  pcoNumbers: new Set(),
  soRefs: new Set(),
});

/**
 * Which order each "reserved for orders" (pick_only) stock row was bought for
 *
 * pick_only keeps wine off every list but lets an order hold and pick it. On
 * its own the flag does not say WHICH order, so once free stock ran short a
 * distributor's trade order could take the bottles bought for a private
 * client (audit 15 Dec 2026, F1). There is no column on wms_stock naming the
 * order, so the claim is read from Buying, which does record it: a purchase
 * line's allocation names the PCO or Zoho SO it was bought for, and
 * buy_line_shipments ties that line to the shipment the stock row came in on.
 *
 * Known gap (no migration by design): a row only carries the shipment it was
 * FIRST received on, so cases merged into an older row of the same wine, bay
 * and owner are not traced to their purchase and read as unclaimed. Those
 * keep the pre-audit behaviour (any order naming the owner may take them).
 *
 * A PCO and the Zoho SO raised for it are one order, so both the asking order
 * and the claimed one are widened to their linked twins before comparing. A
 * Zoho SO whose reference number names the allocation's PCO number is that
 * PCO too (an LPO-raised or hand-raised SO carries no link column). An order
 * that already holds the row is always allowed: the hold is the promise.
 *
 * A row reads 'other_order' only when a DIFFERENT order is positively
 * identified: two different Zoho SOs, two different PCOs, or an asker that is
 * neither (a draft hold). Where the link data is missing and the two cannot
 * be told apart, the row reads 'unclaimed', so the order the stock was bought
 * for is never refused its own wine.
 *
 * @example
 *   const claims = await getPickOnlyClaims({ stockIds, orderIds: [salesOrderId] });
 *   claims.claimOf(stockId); // 'this_order' | 'other_order' | 'unclaimed'
 *
 * @param params.stockIds - The candidate rows (non-pick_only ids are ignored)
 * @param params.orderIds - The order asking: Zoho SO id, PCO id, or a draft hold id
 * @returns claimOf(stockId)
 */
const getPickOnlyClaims = async ({
  stockIds,
  orderIds,
}: {
  stockIds: (string | null | undefined)[];
  orderIds: (string | null | undefined)[];
}) => {
  const ids = [...new Set(stockIds.filter((id): id is string => !!id))];
  const claimed = new Map<string, OrderGroup[]>();
  const heldByAsker = new Set<string>();
  const askingIds = [...new Set(orderIds.filter((id): id is string => !!id))];
  let asker: OrderGroup = emptyGroup();
  let askerKnown = false;

  // The reference names the number as a whole token (PCO-12 is not in PCO-123)
  const refNames = (ref: string, number: string) =>
    ref.split(/[^A-Z0-9-]+/).some((token) => token === number);
  const sameOrder = (claim: OrderGroup) =>
    [...claim.ids].some((id) => asker.ids.has(id)) ||
    [...asker.soRefs].some((ref) => [...claim.pcoNumbers].some((number) => refNames(ref, number))) ||
    [...claim.soRefs].some((ref) => [...asker.pcoNumbers].some((number) => refNames(ref, number)));

  const differentOrder = (claim: OrderGroup) =>
    !askerKnown ||
    (asker.soIds.size > 0 && claim.soIds.size > 0) ||
    (asker.pcoIds.size > 0 && claim.pcoIds.size > 0);

  const claimOf = (stockId: string | null | undefined): PickOnlyClaim => {
    if (!stockId) return 'unclaimed';
    if (heldByAsker.has(stockId)) return 'this_order';
    const groups = claimed.get(stockId);
    if (!groups || groups.length === 0) return 'unclaimed';
    if (groups.some(sameOrder)) return 'this_order';
    return groups.some(differentOrder) ? 'other_order' : 'unclaimed';
  };

  if (ids.length === 0 || !(await tableReady('buy_allocations')) || !(await tableReady('buy_line_shipments'))) {
    return { claimOf };
  }

  const claims = await client<
    { stockId: string; pcoId: string | null; soId: string | null; pcoNumber: string | null }[]
  >`
    SELECT s.id AS "stockId", a.pco_id AS "pcoId", a.so_id AS "soId",
           NULLIF(a.pco_number, '') AS "pcoNumber"
    FROM wms_stock s
    JOIN buy_line_shipments bls ON bls.shipment_id = s.shipment_id
    JOIN buy_purchase_lines l ON l.id = bls.line_id
    JOIN buy_allocations a ON a.id = bls.allocation_id
    WHERE s.id = ANY(${ids}::uuid[])
      AND s.pick_only
      AND (a.pco_id IS NOT NULL OR a.so_id IS NOT NULL)
      -- Same wine and vintage (LWIN11), and the same bottle size when both are full LWIN18s
      AND left(replace(l.lwin18, '-', ''), 11) = left(replace(s.lwin18, '-', ''), 11)
      AND (
        length(replace(l.lwin18, '-', '')) <> 18
        OR length(replace(s.lwin18, '-', '')) <> 18
        OR right(replace(l.lwin18, '-', ''), 5) = right(replace(s.lwin18, '-', ''), 5)
      )
  `;

  if (claims.length === 0) return { claimOf };

  /*
    Every PCO and Zoho SO the claims and the asker name, with their linked
    twins (either link column) and the SO's reference number.
  */
  const named = [
    ...new Set([
      ...askingIds,
      ...claims.flatMap((row) => [row.pcoId, row.soId]).filter((id): id is string => !!id),
    ]),
  ];
  const links = await client<
    { pcoId: string | null; pcoNumber: string | null; soId: string | null; soRef: string | null }[]
  >`
    SELECT pco.id AS "pcoId", pco.order_number AS "pcoNumber",
           so.id AS "soId", so.reference_number AS "soRef"
    FROM private_client_orders pco
    LEFT JOIN zoho_sales_orders so
      ON so.private_client_order_id = pco.id
      OR (pco.zoho_salesorder_id IS NOT NULL AND so.zoho_salesorder_id = pco.zoho_salesorder_id)
    WHERE pco.id = ANY(${named}::uuid[])
    UNION
    SELECT pco.id, pco.order_number, so.id, so.reference_number
    FROM zoho_sales_orders so
    LEFT JOIN private_client_orders pco
      ON pco.id = so.private_client_order_id
      OR (so.zoho_salesorder_id IS NOT NULL AND pco.zoho_salesorder_id = so.zoho_salesorder_id)
    WHERE so.id = ANY(${named}::uuid[])
  `;

  const groupOf = (orderIdsOfGroup: (string | null)[], pcoNumber: string | null = null) => {
    const group = emptyGroup();
    const wanted = new Set(orderIdsOfGroup.filter((id): id is string => !!id));
    for (const id of wanted) group.ids.add(id);
    if (pcoNumber) group.pcoNumbers.add(pcoNumber.toUpperCase());
    for (const row of links) {
      if (!(row.pcoId && wanted.has(row.pcoId)) && !(row.soId && wanted.has(row.soId))) continue;
      if (row.pcoId) {
        group.ids.add(row.pcoId);
        group.pcoIds.add(row.pcoId);
      }
      if (row.soId) {
        group.ids.add(row.soId);
        group.soIds.add(row.soId);
      }
      if (row.pcoNumber) group.pcoNumbers.add(row.pcoNumber.toUpperCase());
      if (row.soRef) group.soRefs.add(row.soRef.toUpperCase());
    }
    return group;
  };

  for (const row of claims) {
    const groups = claimed.get(row.stockId) ?? [];
    groups.push(groupOf([row.pcoId, row.soId], row.pcoNumber));
    claimed.set(row.stockId, groups);
  }

  if (askingIds.length > 0) {
    asker = groupOf(askingIds);
    askerKnown = asker.pcoIds.size > 0 || asker.soIds.size > 0;

    const holding = await client<{ stockId: string }[]>`
      SELECT DISTINCT stock_id AS "stockId" FROM wms_stock_reservations
      WHERE stock_id = ANY(${ids}::uuid[]) AND status = 'active'
        AND order_id = ANY(${[...asker.ids]}::uuid[])
    `;
    for (const row of holding) heldByAsker.add(row.stockId);
  }

  return { claimOf };
};

export default getPickOnlyClaims;
