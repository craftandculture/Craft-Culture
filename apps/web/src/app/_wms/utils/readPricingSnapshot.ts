import { and, eq, sql } from 'drizzle-orm';

import db from '@/database/client';
import { wmsOwnerProductPricing, wmsProductPricing } from '@/database/schema';

import lwinPakKey from './lwinPakKey';
import ownerPricingReady from './ownerPricingReady';
import pakKeyOf from './pakKeyOf';

/** The stored figures a pricing write can move, as the history records them */
export const SNAPSHOT_FIELDS = [
  'importPricePerBottle',
  'costOverridePerBottle',
  'logisticsPerBottle',
  'transferPricePerBottle',
  'sellingPricePerBottle',
  'sellMarginPct',
  'b2bMarginPct',
  'pcMarginPct',
] as const;

export type SnapshotField = (typeof SNAPSHOT_FIELDS)[number] | 'released';

export type PricingSnapshot = Partial<Record<SnapshotField, number | null>>;

/**
 * A wine's stored pricing as a read would find it, for the history
 *
 * The owner's own row where that owner has forked the wine, otherwise the
 * shared pack-agnostic row. `released` is 1 or 0 so a release reads as a
 * change like any other.
 *
 * @example
 *   const before = await readPricingSnapshot('1104653-2020-06-00750', ownerId);
 *
 * @param lwin18 - Any pack of the wine
 * @param ownerId - The owner whose figures to read, where known
 * @returns The figures, empty when the wine has no pricing yet
 */
const readPricingSnapshot = async (
  lwin18: string,
  ownerId?: string | null,
) => {
  const pakKey = pakKeyOf(lwin18);

  const [shared] = await db
    .select()
    .from(wmsProductPricing)
    .where(sql`${lwinPakKey(wmsProductPricing.lwin18)} = ${pakKey}`)
    .limit(1);

  const [own] =
    ownerId && (await ownerPricingReady())
      ? await db
          .select()
          .from(wmsOwnerProductPricing)
          .where(
            and(
              eq(wmsOwnerProductPricing.ownerId, ownerId),
              eq(wmsOwnerProductPricing.pakKey, pakKey),
            ),
          )
          .limit(1)
      : [];

  const source = own ?? shared;
  const snapshot: PricingSnapshot = {};

  for (const field of SNAPSHOT_FIELDS) {
    snapshot[field] = source?.[field] ?? null;
  }

  snapshot.released = shared ? (shared.pricingReleasedAt ? 1 : 0) : null;

  return snapshot;
};

export default readPricingSnapshot;
