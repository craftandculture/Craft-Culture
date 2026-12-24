'use client';

import describeClientPayment from '../utils/describeClientPayment';

export interface ClientPaymentChipProps {
  order: {
    status: string;
    clientPaidAt?: Date | string | null;
    clientPaymentReference?: string | null;
  };
}

/**
 * "Paid" or "Hold" beside an order in the distributor's list, with the
 * payment date and reference on hover
 */
const ClientPaymentChip = ({ order }: ClientPaymentChipProps) => {
  const payment = describeClientPayment(order);
  if (!payment) return null;

  const isPaid = payment.tone === 'paid';

  return (
    <span
      title={`${payment.title}. ${payment.detail}`}
      className={`inline-block rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
        isPaid ? 'bg-fill-success/10 text-text-success' : 'bg-fill-warning/15 text-text-warning'
      }`}
    >
      {isPaid ? 'Paid' : 'Hold'}
    </span>
  );
};

export default ClientPaymentChip;
