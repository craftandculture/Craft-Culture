import db from '@/database/client';
import { privateClientOrderActivityLogs } from '@/database/schema';
import logger from '@/utils/logger';

/** The timeline actions a change to an order's lines is logged under */
export const ITEM_ACTIVITY_ACTIONS = {
  added: 'item_added',
  updated: 'item_updated',
  removed: 'item_removed',
} as const;

export type ItemActivityAction =
  (typeof ITEM_ACTIVITY_ACTIONS)[keyof typeof ITEM_ACTIVITY_ACTIONS];

export interface ItemFieldChange {
  field: string;
  before: unknown;
  after: unknown;
}

/**
 * The money and quantity fields of a line that differ between two versions
 *
 * @example
 *   itemFieldChanges({ quantity: 2 }, { quantity: 3 }, ['quantity']);
 *   // [{ field: 'quantity', before: 2, after: 3 }]
 *
 * @param before - The line before, or null when it is new
 * @param after - The line after, or null when it was removed
 * @param fields - The fields to compare
 * @returns One entry per field whose value changed
 */
export const itemFieldChanges = (
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
  fields: readonly string[],
): ItemFieldChange[] =>
  fields
    .map((field) => ({
      field,
      before: before ? (before[field] ?? null) : null,
      after: after ? (after[field] ?? null) : null,
    }))
    .filter((change) => {
      const a = change.before === null ? null : String(change.before);
      const b = change.after === null ? null : String(change.after);
      return a !== b;
    });

/** The fields of a line that move money or bottles */
export const MONEY_FIELDS = [
  'quantity',
  'pricePerCaseUsd',
  'totalUsd',
  'caseConfig',
] as const;

/**
 * Write each change to an order's lines to its timeline
 *
 * One row per field, with `{ itemId, field, before, after }`, the way
 * adminSetPricing records the figures it replaced. A line's quantity or price
 * could be changed, by C&C or the partner, with nothing left to say what it
 * was before or who changed it. Logged after the change has been made, and a
 * failure to log never undoes it.
 *
 * Staff only (STAFF_ONLY_ACTIVITY_ACTIONS): a line's price is the partner's,
 * never shown to a distributor.
 *
 * @example
 *   await logOrderItemChanges({ orderId, userId, itemId, action: 'item_updated',
 *     changes: itemFieldChanges(item, updated, MONEY_FIELDS) });
 *
 * @param params - The order, who changed it, the line and what changed
 */
const logOrderItemChanges = async ({
  orderId,
  userId,
  partnerId = null,
  itemId,
  action,
  label,
  changes,
}: {
  orderId: string;
  userId: string | null;
  partnerId?: string | null;
  itemId: string;
  action: ItemActivityAction;
  /** The wine, for the note */
  label: string;
  changes: ItemFieldChange[];
}) => {
  if (changes.length === 0) return;

  try {
    await db.insert(privateClientOrderActivityLogs).values(
      changes.map((change) => ({
        orderId,
        userId,
        partnerId,
        action,
        notes: `${label}: ${change.field} ${change.before ?? '—'} → ${change.after ?? '—'}`,
        metadata: {
          itemId,
          field: change.field,
          before: change.before,
          after: change.after,
        },
      })),
    );
  } catch (error) {
    logger.error('[PCO] Could not log a line change', {
      orderId,
      itemId,
      action,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};

export default logOrderItemChanges;
