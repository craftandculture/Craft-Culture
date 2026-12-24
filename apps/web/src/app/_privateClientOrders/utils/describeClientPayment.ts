/** Statuses where the client has not paid the distributor yet */
const BEFORE_PAYMENT = new Set([
  'draft',
  'submitted',
  'under_cc_review',
  'revision_requested',
  'cc_approved',
  'awaiting_partner_verification',
  'awaiting_distributor_verification',
  'verification_suspended',
  'awaiting_client_payment',
]);

/** Statuses where nothing is left to collect or deliver */
const CLOSED = new Set(['delivered', 'cancelled']);

/**
 * Whether a private client order may be released to the client, in words
 * a driver or collector can act on
 *
 * Paid means the distributor has confirmed the client's payment; anything
 * before that is a hold. A partner's report of payment still waits for the
 * distributor to verify it.
 *
 * @example
 *   describeClientPayment({ status: 'client_paid', clientPaidAt: new Date(), clientPaymentReference: 'INV-104' });
 *   // { tone: 'paid', title: 'Paid · release for delivery', detail: '23 Dec 2026 · ref INV-104' }
 *
 * @param order - The order's status and client payment fields
 * @returns The tone and wording, or null when there is nothing to say
 */
const describeClientPayment = (order: {
  status: string;
  clientPaidAt?: Date | string | null;
  clientPaymentReference?: string | null;
}) => {
  if (CLOSED.has(order.status)) return null;

  if (order.status === 'awaiting_payment_verification') {
    return {
      tone: 'hold' as const,
      title: 'Hold · payment reported, not yet verified',
      detail: 'The partner reports the client has paid. Verify the payment before delivering.',
    };
  }

  if (BEFORE_PAYMENT.has(order.status)) {
    return {
      tone: 'hold' as const,
      title: 'Hold · waiting for the client to pay',
      detail: 'Do not deliver until the client has paid and the payment is confirmed here.',
    };
  }

  if (!order.clientPaidAt) return null;

  const day = new Date(order.clientPaidAt).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Dubai',
  });

  return {
    tone: 'paid' as const,
    title: 'Paid · release for delivery',
    detail: [`Client paid ${day}`, order.clientPaymentReference && `ref ${order.clientPaymentReference}`]
      .filter(Boolean)
      .join(' · '),
  };
};

export default describeClientPayment;
