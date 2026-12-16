import { TRPCError } from '@trpc/server';

import findOutrightClose from '../data/findOutrightClose';

/**
 * Refuse a change to a month whose outright sales have been billed
 *
 * The outright counterpart of assertMonthOpen. Outright lines, their owners
 * and splits, partner statement adjustments and freight recovery belong to the
 * month, not to an outlet, and they went into the partners' Zoho bills on the
 * first approval of the month. Changing them afterwards would move a
 * statement away from a bill already raised (October moved to $47,406.78
 * after it was settled), so the change belongs in a later month instead.
 *
 * @example
 *   await assertOutrightMonthOpen('2026-11');
 *
 * @param month - YYYY-MM
 */
const assertOutrightMonthOpen = async (month: string) => {
  const close = await findOutrightClose(month);

  if (close) {
    throw new TRPCError({
      code: 'CONFLICT',
      message: `${month} was approved with ${close.outletName} on ${close.approvedAt.slice(0, 10)}, which billed its outright sales, so it is locked. Record the change as an adjustment in a later month.`,
    });
  }
};

export default assertOutrightMonthOpen;
