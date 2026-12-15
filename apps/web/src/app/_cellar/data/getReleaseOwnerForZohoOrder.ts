import { and, eq, or } from 'drizzle-orm';

import { cellarReleaseRequests, privateClientOrders } from '@/database/schema';

/**
 * The member whose cellar release a Zoho sales order is, if it is one
 *
 * A release is the member's own wine going to them. It is held for them, so it
 * is marked not for sale, and the hold rules that skip not-for-sale stock
 * found nothing to hold: Ahmed's release orders SO-00327 and SO-00328 read
 * "not held — no free stock" against his own bottles (Dec 2026). Draft orders
 * are not synced yet, so the order is known by Zoho's id (stored on the PCO
 * when the release raised it) or by the PCO number in its reference, the same
 * two links getOwnerDeliveryOwners reads.
 *
 * @example
 *   await getReleaseOwnerForZohoOrder({ db, zohoSalesOrderId: '123', referenceNumber: 'PCO-2026-00140' });
 *
 * @param params.zohoSalesOrderId - Zoho's id for the order
 * @param params.referenceNumber - The order's reference, which may name the PCO
 * @returns The member's partner id, or null when the order is not a release
 */
const getReleaseOwnerForZohoOrder = async ({
  db,
  zohoSalesOrderId,
  referenceNumber,
}: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any;
  zohoSalesOrderId?: string | null;
  referenceNumber?: string | null;
}) => {
  const pcoNumber = referenceNumber?.match(/PCO-\d{4}-\d+/i)?.[0]?.toUpperCase();
  if (!zohoSalesOrderId && !pcoNumber) return null;

  const [row]: { ownerId: string | null }[] = await db
    .select({ ownerId: cellarReleaseRequests.partnerId })
    .from(privateClientOrders)
    .innerJoin(
      cellarReleaseRequests,
      eq(cellarReleaseRequests.privateClientOrderId, privateClientOrders.id),
    )
    .where(
      and(
        eq(privateClientOrders.orderKind, 'owner_delivery'),
        or(
          zohoSalesOrderId ? eq(privateClientOrders.zohoSalesOrderId, zohoSalesOrderId) : undefined,
          pcoNumber ? eq(privateClientOrders.orderNumber, pcoNumber) : undefined,
        ),
      ),
    )
    .limit(1);

  return row?.ownerId ?? null;
};

export default getReleaseOwnerForZohoOrder;
