import purposes from './purposes';
import type { Purpose } from './purposes';

export interface AllocationLike {
  purpose: string;
  bottles: number;
  distributorName?: string | null;
  pcoNumber?: string | null;
  soNumber?: string | null;
  clientName?: string | null;
  orderRef?: string | null;
}

/**
 * One allocation in plain words, as the pill and the warehouse read it
 *
 * @example
 *   describeAllocation({ purpose: 'consign', bottles: 12, distributorName: 'City Drinks' });
 *   // 'Consign · City Drinks'
 *
 * @param allocation - The allocation
 * @returns The label, without the bottle count
 */
const describeAllocation = (allocation: AllocationLike) => {
  const label = purposes[allocation.purpose as Purpose]?.label ?? allocation.purpose;
  const who = [
    allocation.distributorName,
    allocation.clientName,
    allocation.pcoNumber ?? allocation.soNumber ?? allocation.orderRef,
  ]
    .filter(Boolean)
    .join(' · ');

  return who ? `${label} · ${who}` : label;
};

export default describeAllocation;
