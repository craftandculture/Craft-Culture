import db from '@/database/client';
import { wmsPricingChanges } from '@/database/schema';
import logger from '@/utils/logger';

export type PricingChange = Omit<
  typeof wmsPricingChanges.$inferInsert,
  'id' | 'createdAt'
>;

/** Equal to the cent (or the hundredth of a percent): float noise is not a change */
const same = (a: number | null | undefined, b: number | null | undefined) =>
  (a ?? null) === (b ?? null) ||
  (a != null && b != null && Math.abs(a - b) < 0.005);

/**
 * Record pricing changes in the history, never failing the price write
 *
 * The history is a record of the write, not part of it: if the table is
 * missing (a deploy whose migration did not run) or the insert fails, the
 * price still saves and the failure is logged. Entries whose value did not
 * actually move are dropped.
 *
 * @example
 *   await recordPricingChanges([{ scope: 'owner_rates', ownerId, field: 'inbondMarginPct', oldValue: 10, newValue: 12.5, changedBy }]);
 *
 * @param changes - The changes to record
 * @returns How many were recorded
 */
const recordPricingChanges = async (changes: PricingChange[]) => {
  const moved = changes.filter(
    (change) => change.note || !same(change.oldValue, change.newValue),
  );

  if (moved.length === 0) return 0;

  try {
    await db.insert(wmsPricingChanges).values(moved);
    return moved.length;
  } catch (error) {
    logger.error('Pricing history not recorded', { error, count: moved.length });
    return 0;
  }
};

export default recordPricingChanges;
