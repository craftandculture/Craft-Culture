import type { PaymentStatus } from '../types/Board';

const LABELS: Record<PaymentStatus, string> = {
  overdue: 'Overdue',
  not_yet_due: 'Not yet due',
  awaiting_delivery: 'On hold · not delivered',
  to_pay: 'To pay',
  requested: 'Requested',
  confirmed: 'Confirmed',
  on_hold: 'On hold',
  waiting_kevin: 'Waiting for Kevin',
  waiting_approval: 'Waiting for approval',
  scheduled: 'Scheduled',
  disputed: 'Disputed',
  consignment: 'Consignment · due when sold',
  old: 'Over 6 months',
  parked: 'Parked · clear in Zoho',
};

/**
 * A status as staff read it
 *
 * @example
 *   statusLabel('waiting_kevin'); // 'Waiting for Kevin'
 *
 * @param status - The status
 * @returns Its label
 */
const statusLabel = (status: string) => LABELS[status as PaymentStatus] ?? status;

export default statusLabel;
