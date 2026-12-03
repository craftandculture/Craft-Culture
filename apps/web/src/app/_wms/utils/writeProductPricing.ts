import { sql } from 'drizzle-orm';

import db from '@/database/client';
import {
  logisticsShipmentItems,
  wmsProductPricing,
  wmsStock,
} from '@/database/schema';
import logger from '@/utils/logger';

import applyProductPricingWrite from './applyProductPricingWrite';
import lwinPakKey from './lwinPakKey';
import pakKeyOf from './pakKeyOf';
import readPricingSnapshot from './readPricingSnapshot';
import type { PricingSnapshot, SnapshotField } from './readPricingSnapshot';
import recordPricingChanges from './recordPricingChanges';

type PricingFields = Partial<typeof wmsProductPricing.$inferInsert>;

/**
 * Write a wine's pricing to the row that reads will find, and record it
 *
 * Every per-wine pricing edit comes through here (see
 * `applyProductPricingWrite` for which row is written, and the owner fork).
 * The wine's figures are read before and after, and whatever moved goes into
 * the pricing history with who moved it. The history never fails the write.
 *
 * @example
 *   await writeProductPricing({ lwin18, ownerId, set: { costOverridePerBottle: 11.64 }, userId });
 *
 * @param lwin18 - Any pack of the wine
 * @param set - The fields to write
 * @param userId - Who is writing
 * @param ownerId - The partner whose holding this is, where known
 * @returns How many rows were written, and whether it was one owner's own
 */
const writeProductPricing = async (args: {
  lwin18: string;
  set: PricingFields;
  userId: string;
  ownerId?: string | null;
}) => {
  const { lwin18, userId, ownerId } = args;

  const before: PricingSnapshot | null = await readPricingSnapshot(
    lwin18,
    ownerId,
  ).catch((error: unknown) => {
    logger.error('Pricing history: could not read before', { error, lwin18 });
    return null;
  });

  const result = await applyProductPricingWrite(args);

  if (!before) return result;

  try {
    const after = await readPricingSnapshot(lwin18, ownerId);
    const pakKey = pakKeyOf(lwin18);
    const [named] = await db
      .select({ productName: wmsStock.productName })
      .from(wmsStock)
      .where(sql`${lwinPakKey(wmsStock.lwin18)} = ${pakKey}`)
      .limit(1);
    // A wine still in transit has no stock row yet; its shipment line names it
    const [inbound] = named
      ? []
      : await db
          .select({ productName: logisticsShipmentItems.productName })
          .from(logisticsShipmentItems)
          .where(sql`${lwinPakKey(logisticsShipmentItems.lwin)} = ${pakKey}`)
          .limit(1);

    await recordPricingChanges(
      (Object.keys(after) as SnapshotField[])
        /*
          A wine with no pricing row gets one with a placeholder import of 0
          the first time anything is written (a release, say). That is not a
          price anyone set, so "none → 0" is left out of the history.
        */
        .filter(
          (field) =>
            !(
              field === 'importPricePerBottle' &&
              before[field] == null &&
              after[field] === 0
            ),
        )
        .map((field) => ({
        scope: 'wine',
        ownerId: result.ownerOnly ? (ownerId ?? null) : null,
        pakKey,
        lwin18,
        productName: named?.productName ?? inbound?.productName ?? null,
        field,
        oldValue: before[field] ?? null,
        newValue: after[field] ?? null,
        changedBy: userId,
      })),
    );
  } catch (error) {
    logger.error('Pricing history not recorded', { error, lwin18 });
  }

  return result;
};

export default writeProductPricing;
