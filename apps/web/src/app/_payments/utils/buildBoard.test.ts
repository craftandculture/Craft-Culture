import { describe, expect, it } from 'vitest';

import buildBoard from './buildBoard';
import cyclePeriod from './cyclePeriod';
import type { Followup, ManualLine, PayableLine, ReceivableLine } from '../types/Board';

/** The 27 Nov 2026 figures from the Payments mock-up, judged on 1 Dec */
const today = '2026-12-01';

const inv = (over: Partial<ReceivableLine> & Pick<ReceivableLine, 'refId' | 'customerName' | 'balance' | 'currency'>): ReceivableLine => ({
  number: over.refId,
  invoiceDate: '2026-11-01',
  dueDate: null,
  subject: null,
  paymentTerms: null,
  pco: null,
  ...over,
});

const receivables: ReceivableLine[] = [
  inv({ refId: 'INV-000503', customerName: 'Compass Box', balance: 2000, currency: 'USD', dueDate: '2026-11-12' }),
  inv({ refId: 'INV-000434', customerName: 'Centaurus', balance: 20000, currency: 'AED', invoiceDate: '2026-10-25' }),
  inv({ refId: 'INV-000537', customerName: 'Centaurus', balance: 19307.45, currency: 'AED', invoiceDate: '2026-11-18' }),
  inv({ refId: 'INV-000538', customerName: 'Centaurus', balance: 46169.63, currency: 'AED', invoiceDate: '2026-11-24' }),
  inv({ refId: 'INV-000530', customerName: 'City Drinks', balance: 2331.58, currency: 'USD', pco: { number: 'PCO-112', status: 'delivered', deliveredAt: '2026-11-20T10:00:00.000Z' } }),
  inv({ refId: 'INV-000472', customerName: 'City Drinks', balance: 3113.87, currency: 'USD', dueDate: '2026-11-15', pco: { number: 'PCO-099', status: 'awaiting_client_payment', deliveredAt: null } }),
  inv({ refId: 'INV-000504', customerName: 'City Drinks', balance: 29100.53, currency: 'USD', dueDate: '2026-12-05' }),
  inv({ refId: 'INV-000479', customerName: 'Altamura', balance: 900.62, currency: 'AED', dueDate: '2026-12-08' }),
  inv({ refId: 'INV-TBS-USD', customerName: 'The Bottle Store', balance: 30952.57, currency: 'USD', dueDate: '2026-12-03' }),
  inv({ refId: 'INV-TBS-AED', customerName: 'The Bottle Store', balance: 21787.75, currency: 'AED', dueDate: '2026-12-19' }),
  inv({ refId: 'INV-CONS', customerName: 'City Drinks', balance: 241102.16, currency: 'USD', subject: 'CONSIGNMENT_CRURATED', dueDate: '2026-09-01' }),
  // Known as consignment only from Distribution: the Zoho list has no subject
  inv({ refId: 'INV-CD-OLDCONS', customerName: 'City Drinks', balance: 1000, currency: 'USD', dueDate: '2026-10-01', consignment: true }),
  inv({ refId: 'INV-000419', customerName: 'JMK', balance: 11364.42, currency: 'AED', dueDate: '2026-10-01' }),
  inv({ refId: 'INV-VIVIR', customerName: 'Vivir', balance: 35675, currency: 'USD', dueDate: '2025-03-14' }),
];

const bill = (refId: string, vendorName: string, balance: number, currency: string, dueDate: string): PayableLine => ({
  refId, number: refId, vendorName, billDate: '2026-11-20', dueDate, balance, currency,
});

const payables = [
  bill('B-CULT', 'Cult Wines', 40907.98, 'USD', '2026-11-27'),
  bill('B-WILK', 'Wilkinson Vintners', 25547.72, 'GBP', '2026-11-27'),
  bill('B-ALB', 'Albatrans', 6835.59, 'USD', '2026-11-30'),
  bill('B-TBS', 'The Bottle Store', 3000.76, 'AED', '2026-12-10'),
  { ...bill('B-CB', 'Compass Box', 104967.16, 'USD', '2026-06-01'), number: 'Consignment Stock', consignment: true },
  bill('B-LOTOS', 'Lotos', 37000, 'USD', '2025-01-10'),
];

const manual: ManualLine[] = [
  { refId: 'm1', direction: 'out', counterparty: 'Cru Wine', reference: 'Refund · INV-000374', amount: 1732.8, currency: 'USD', dueOn: null },
];

const f = (kind: Followup['kind'], refId: string, status: string, nextChaseOn: string | null = null): Followup => ({
  kind, refId, status, nextChaseOn, waitingOn: null, updatedAt: '2026-11-27T09:00:00.000Z',
});

const followups = [
  f('invoice', 'INV-000537', 'confirmed', '2026-12-01'),
  f('invoice', 'INV-000530', 'requested', '2026-12-02'),
  f('bill', 'B-CULT', 'waiting_kevin'),
  f('bill', 'B-WILK', 'on_hold'),
  f('manual', 'm1', 'waiting_kevin'),
  f('invoice', 'INV-000419', 'consignment'),
];

const board = buildBoard({ receivables, payables, manual, followups, notes: [], today });
const find = (name: string, label?: string) =>
  board.groups.find((g) => g.name === name && (!label || g.label.includes(label)));

describe('buildBoard', () => {
  it('matches the mock-up tiles', () => {
    expect(board.tiles.moneyIn.totals).toEqual([
      { currency: 'AED', amount: 108165.45 },
      { currency: 'USD', amount: 67498.55 },
    ]);
    expect(board.tiles.overdue.totals).toEqual([
      { currency: 'AED', amount: 39307.45 },
      { currency: 'USD', amount: 4331.58 },
    ]);
    expect(board.tiles.moneyOut.totals).toEqual([
      { currency: 'AED', amount: 3000.76 },
      { currency: 'USD', amount: 49476.37 },
      { currency: 'GBP', amount: 25547.72 },
    ]);
    expect(board.consignment.in.count).toBe(3);
    expect(board.consignment.in.totals).toEqual([
      { currency: 'AED', amount: 11364.42 },
      { currency: 'USD', amount: 242102.16 },
    ]);
    expect(board.consignment.out.totals).toEqual([{ currency: 'USD', amount: 104967.16 }]);
    expect(board.old.in.totals).toEqual([{ currency: 'USD', amount: 35675 }]);
    expect(board.old.out.totals).toEqual([{ currency: 'USD', amount: 37000 }]);
  });

  it('puts consignment apart, either way, and never chases it', () => {
    const cons = board.groups.filter((g) => g.section === 'consignment');
    expect(cons.map((g) => `${g.side}:${g.name}`).sort()).toEqual(['in:City Drinks', 'in:JMK', 'out:Compass Box']);
    expect(cons.every((g) => !g.overdue)).toBe(true);
    expect(find('City Drinks', '2 invoices')?.lines.map((l) => l.refId).sort()).toEqual(['INV-CD-OLDCONS', 'INV-CONS']);
  });

  it('moves items over six months overdue to Old items', () => {
    expect(find('Vivir')?.section).toBe('old');
    expect(find('Vivir')?.overdue).toBe(false);
    expect(find('Lotos')?.section).toBe('old');
  });

  it('groups Centaurus by its 21st–20th period, due the 25th', () => {
    const oct = find('Centaurus', '21 Oct');
    expect(oct?.lines.map((l) => l.refId)).toEqual(['INV-000434', 'INV-000537']);
    expect(oct?.dueOn).toBe('2026-11-25');
    expect(oct?.label).toBe('Period 21 Oct – 20 Nov · 2 invoices');
    // Chase date reached today, so it comes back to Needs action
    expect(oct?.section).toBe('action');
    expect(oct?.status).toBe('confirmed');
    expect(find('Centaurus', '21 Nov')?.section).toBe('notdue');
  });

  it('holds a City Drinks PCO invoice until delivery, then makes it due', () => {
    expect(find('City Drinks', 'INV-000472')?.section).toBe('hold');
    expect(find('City Drinks', 'INV-000472')?.status).toBe('awaiting_delivery');
    const delivered = find('City Drinks', 'INV-000530');
    expect(delivered?.overdue).toBe(true);
    expect(delivered?.section).toBe('chasing');
  });

  it('puts overdue and waiting-for-Kevin rows in Needs action', () => {
    expect(find('Compass Box', 'INV-000503')?.section).toBe('action');
    expect(find('Compass Box', 'INV-000503')?.overdueDays).toBe(19);
    expect(find('Cult Wines')?.section).toBe('action');
    expect(find('Cru Wine')?.section).toBe('action');
    expect(find('Wilkinson Vintners')?.section).toBe('hold');
    expect(board.groups[0]?.name).toBe('Compass Box');
  });

  it('leaves the not-yet-due rows collapsed', () => {
    const later = board.groups.filter((g) => g.section === 'notdue').map((g) => g.name);
    expect(later).toEqual(['The Bottle Store', 'City Drinks', 'Altamura', 'The Bottle Store', 'The Bottle Store', 'Centaurus']);
  });
});

describe('cyclePeriod', () => {
  it('rolls over the year', () => {
    expect(cyclePeriod('2026-12-22')).toEqual({ start: '2026-12-21', end: '2027-01-20', due: '2027-01-25' });
    expect(cyclePeriod('2027-01-05')).toEqual({ start: '2026-12-21', end: '2027-01-20', due: '2027-01-25' });
  });
});
