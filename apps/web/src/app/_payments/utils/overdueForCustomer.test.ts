import { describe, expect, it } from 'vitest';

import overdueForCustomer from './overdueForCustomer';
import type { PaymentGroup } from '../types/Board';

const group = (over: Partial<PaymentGroup>): PaymentGroup => ({
  key: 'k',
  kind: 'invoice',
  side: 'in',
  name: 'CD General Trading LLC',
  label: 'INV-1',
  rule: null,
  currency: 'USD',
  amount: 1000,
  section: 'action',
  status: 'overdue',
  overdue: true,
  dueOn: '2026-11-01',
  overdueDays: 49,
  nextChaseOn: null,
  waitingOn: null,
  lines: [{ refId: '1', number: 'INV-1', date: null, dueOn: null, amount: 1000, pco: null }],
  notes: [],
  ...over,
});

describe('overdueForCustomer', () => {
  it('describes the overdue money of the same customer however the name is written', () => {
    const text = overdueForCustomer(
      [group({}), group({ key: 'k2', amount: 500.4, overdueDays: 12, lines: [] })],
      'C.D. General Trading L.L.C',
    );

    expect(text).toContain('1 overdue invoice');
    expect(text).toContain('USD 1,500');
    expect(text).toContain('oldest 49 days');
  });

  it('says nothing for a customer with nothing overdue', () => {
    expect(overdueForCustomer([group({ overdue: false })], 'CD General Trading LLC')).toBeNull();
    expect(overdueForCustomer([group({ side: 'out' })], 'CD General Trading LLC')).toBeNull();
    expect(overdueForCustomer([group({})], 'Centaurus Trading')).toBeNull();
  });
});
