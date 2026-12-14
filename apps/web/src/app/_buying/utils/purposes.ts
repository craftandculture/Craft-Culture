/**
 * Why a bottle was bought (Kevin, 14 Dec 2026)
 *
 * Consign, Replenish and Pre-order are always for a distributor. Pre-order is
 * a distributor's Zoho sales order; Private client is a PCO line (Cellar
 * members included).
 */
const purposes = {
  stock: { label: 'Stock', needsDistributor: false, holdOnArrival: false },
  consign: { label: 'Consign', needsDistributor: true, holdOnArrival: true },
  replenish: { label: 'Replenish', needsDistributor: true, holdOnArrival: false },
  preorder: { label: 'Pre-order', needsDistributor: true, holdOnArrival: false },
  private_client: { label: 'Private client', needsDistributor: false, holdOnArrival: false },
} as const;

export type Purpose = keyof typeof purposes;

export default purposes;
