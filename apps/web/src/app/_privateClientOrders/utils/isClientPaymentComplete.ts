import type { ClientPaymentDetails } from '../components/ClientPaymentFields';

/**
 * Whether a distributor's client payment details can be sent
 *
 * @example
 *   isClientPaymentComplete({ paidOn: '2026-12-23', reference: 'INV-104' }); // true
 *
 * @param details - The payment date and invoice number typed in
 * @returns True when both are filled in
 */
const isClientPaymentComplete = (details: ClientPaymentDetails) =>
  details.reference.trim().length >= 2 && /^\d{4}-\d{2}-\d{2}$/.test(details.paidOn);

export default isClientPaymentComplete;
