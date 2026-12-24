'use client';

import Input from '@/app/_ui/components/Input/Input';

import todayInDubai from '../utils/todayInDubai';

/** What a distributor records when the client has paid */
export interface ClientPaymentDetails {
  /** The day the client paid, YYYY-MM-DD */
  paidOn: string;
  /** The distributor's invoice or receipt number for the payment */
  reference: string;
}

export interface ClientPaymentFieldsProps {
  value: ClientPaymentDetails;
  onChange: (value: ClientPaymentDetails) => void;
  disabled?: boolean;
}

/**
 * Payment date and invoice number, asked for when a distributor confirms
 * that the client has paid
 *
 * Both are kept on the order, so whoever collects or delivers it, and C&C
 * when it requests the distributor's payment, can see that the order is paid
 * without asking in chat.
 */
const ClientPaymentFields = ({ value, onChange, disabled }: ClientPaymentFieldsProps) => (
  <div className="flex flex-col gap-3 pt-2 sm:flex-row">
    <label className="flex flex-col gap-1 text-xs text-text-muted">
      Payment date
      <Input
        type="date"
        value={value.paidOn}
        max={todayInDubai()}
        disabled={disabled}
        onChange={(e) => onChange({ ...value, paidOn: e.target.value })}
        className="h-9 w-full sm:w-40"
      />
    </label>
    <label className="flex flex-1 flex-col gap-1 text-xs text-text-muted">
      Your invoice or receipt number
      <Input
        value={value.reference}
        placeholder="e.g. CDR invoice number"
        maxLength={120}
        disabled={disabled}
        onChange={(e) => onChange({ ...value, reference: e.target.value })}
        className="h-9"
      />
    </label>
  </div>
);

export default ClientPaymentFields;
