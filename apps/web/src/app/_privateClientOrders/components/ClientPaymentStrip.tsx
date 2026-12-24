'use client';

import { IconCircleCheck, IconHandStop } from '@tabler/icons-react';

import Icon from '@/app/_ui/components/Icon/Icon';

import describeClientPayment from '../utils/describeClientPayment';

export interface ClientPaymentStripProps {
  order: {
    status: string;
    clientPaidAt?: Date | string | null;
    clientPaymentReference?: string | null;
  };
}

/**
 * Paid or hold, at the top of a distributor's order, so whoever collects
 * or delivers it knows straight away whether it may go to the client
 */
const ClientPaymentStrip = ({ order }: ClientPaymentStripProps) => {
  const payment = describeClientPayment(order);
  if (!payment) return null;

  const isPaid = payment.tone === 'paid';

  return (
    <div
      className={`flex items-start gap-3 rounded-lg border px-4 py-3 ${
        isPaid
          ? 'border-fill-success/40 bg-fill-success/5'
          : 'border-fill-warning/50 bg-fill-warning/5'
      }`}
    >
      <Icon
        icon={isPaid ? IconCircleCheck : IconHandStop}
        size="md"
        colorRole={isPaid ? 'success' : 'warning'}
        className="mt-0.5 shrink-0"
      />
      <div className="min-w-0">
        <div
          className={`text-sm font-semibold ${isPaid ? 'text-text-success' : 'text-text-warning'}`}
        >
          {payment.title}
        </div>
        <div className="text-xs text-text-muted">{payment.detail}</div>
      </div>
    </div>
  );
};

export default ClientPaymentStrip;
