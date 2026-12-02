import shortDay from './shortDay';
import type { PaymentGroup } from '../types/Board';

/**
 * The one line of timing a row shows: next chase, how overdue, or when due
 *
 * @example
 *   whenText(group, '2026-12-01'); // '19 days overdue'
 *
 * @param group - The row
 * @param today - Today's Dubai date
 * @returns The timing text
 */
const whenText = (group: PaymentGroup, today: string) => {
  if (group.status === 'awaiting_delivery') return 'Due on delivery';
  if (group.nextChaseOn) {
    if (group.nextChaseOn > today) return `Next chase ${shortDay(group.nextChaseOn)}`;
    if (group.nextChaseOn === today) return 'Chase today';
    return `Chase was due ${shortDay(group.nextChaseOn)}`;
  }
  if (group.overdueDays !== null) {
    if (group.overdueDays === 0) return 'Due today';
    return `${group.overdueDays} ${group.overdueDays === 1 ? 'day' : 'days'} overdue`;
  }
  return group.dueOn ? `Due ${shortDay(group.dueOn)}` : 'No due date';
};

export default whenText;
