import { type SQL, and, eq, isNull, notInArray } from 'drizzle-orm';

import { cellarReleaseRequests, privateClientOrders } from '@/database/schema';

/**
 * The member whose cellar release a Zoho sales order is, if it is one
 *
 * A release is the member's own wine going to them. It is held for them, so it
 * is marked not for sale, and the hold rules that skip not-for-sale stock
 * found nothing to hold: Ahmed's release orders SO-00327 and SO-00328 read
 * "not held — no free stock" against his own bottles (Dec 2026). Draft orders
 * are not synced yet, so the order is known by Zoho's id (stored on the PCO
 * when the release raised it), or by the PCO number in its reference only while
 * that PCO has no Zoho order linked. Draft and cancelled releases hold nothing.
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

  const releaseOwner = (match: SQL | undefined) =>
    db
      .select({ ownerId: cellarReleaseRequests.partnerId })
      .from(privateClientOrders)
      .innerJoin(
        cellarReleaseRequests,
        eq(cellarReleaseRequests.privateClientOrderId, privateClientOrders.id),
      )
      .where(
        and(
          eq(privateClientOrders.orderKind, 'owner_delivery'),
          notInArray(cellarReleaseRequests.status, ['draft', 'cancelled']),
          match,
        ),
      )
      .limit(1) as Promise<{ ownerId: string | null }[]>;

  /*
    The stored link decides. The reference is free text (the LPO tool copies a
    client's PO number into it), so it is trusted only for a release PCO that
    no Zoho order has been linked to yet: a trade order quoting a release's PCO
    number must not reach the member's kept-back wine.
  */
  if (zohoSalesOrderId) {
    const [linked] = await releaseOwner(
      eq(privateClientOrders.zohoSalesOrderId, zohoSalesOrderId),
    );
    if (linked) return linked.ownerId ?? null;
  }
  if (!pcoNumber) return null;

  const [byReference] = await releaseOwner(
    and(
      eq(privateClientOrders.orderNumber, pcoNumber),
      isNull(privateClientOrders.zohoSalesOrderId),
    ),
  );

  return byReference?.ownerId ?? null;
};

export default getReleaseOwnerForZohoOrder;
