import { zohoFetch } from './client';
import type { ZohoBillsListResponse } from './types';

/**
 * Live (non-void) Zoho bills to one vendor that carry a reference
 *
 * Asked before raising a settlement bill, so a retry, a late queued run or a
 * second click adopts or reports the bill already in Zoho instead of raising
 * a duplicate the partner could be paid twice on. Zoho's reference filter is
 * not guaranteed to be exact, so the reference is compared again here, case
 * and spacing aside.
 *
 * @example
 *   const existing = await findBillsByReference({
 *     vendorId: '4600000000012345',
 *     referenceNumber: 'CS-2026-0042',
 *   });
 *
 * @param options - The vendor and the reference to look for
 * @returns The matching bills, newest first as Zoho lists them
 */
const findBillsByReference = async (options: {
  vendorId: string;
  referenceNumber: string;
}) => {
  const params = new URLSearchParams({
    vendor_id: options.vendorId,
    reference_number: options.referenceNumber,
    per_page: '200',
  });

  const response = await zohoFetch<ZohoBillsListResponse>(`/bills?${params.toString()}`);
  const squash = (value: string | undefined) =>
    (value ?? '').toUpperCase().replace(/\s+/g, ' ').trim();
  const wanted = squash(options.referenceNumber);

  return (response.bills ?? []).filter(
    (bill) =>
      bill.status !== 'void' &&
      bill.vendor_id === options.vendorId &&
      squash(bill.reference_number) === wanted,
  );
};

export default findBillsByReference;
