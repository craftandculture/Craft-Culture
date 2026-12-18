import { describe, expect, it, vi } from 'vitest';

vi.mock('@/server.config', () => ({ default: { appUrl: 'https://wine.craftculture.xyz' } }));

import buildPartnerSummaryEmail, { type PartnerSummaryOrder } from './buildPartnerSummaryEmail';

const order = (n: number, stage: PartnerSummaryOrder['stage'] = 'packed'): PartnerSummaryOrder => ({
  orderId: `id-${n}`,
  orderNumber: `PCO-2026-${String(n).padStart(5, '0')}`,
  client: 'A Client',
  box: 'Discovery box',
  bottles: 3,
  stage,
});

describe('buildPartnerSummaryEmail', () => {
  it('counts packed and sent and reads the headline in words', () => {
    const email = buildPartnerSummaryEmail({ orders: [order(1), order(2), order(3, 'sent')], wines: [], name: 'Jeannie', day: 'Saturday 19 December' });
    expect(email.headline).toBe('Three of your orders moved on today');
    expect(email.body).toContain('2 orders packed and 1 order sent to the distributor');
    expect(email.steps[2]).toEqual({ mark: '→', label: 'PCO-2026-00003 · A Client · Discovery box', when: 'Sent to the distributor · 3 btl' });
    expect(email.rows.map((r) => r.label)).toEqual(['Packed', 'Sent to the distributor', 'Bottles']);
  });

  it('shows an order once, at the furthest stage, including at the distributor', () => {
    const email = buildPartnerSummaryEmail({ orders: [order(1, 'arrived')], wines: [], name: 'x', day: 'd' });
    expect(email.headline).toBe('One of your orders reached the distributor today');
    expect((email.steps[0] as { when: string }).when.startsWith('At the distributor')).toBe(true);
  });

  it('caps orders at 25 and wines at 12', () => {
    const orders = Array.from({ length: 30 }, (_, i) => order(i + 1));
    const wines = Array.from({ length: 20 }, (_, i) => ({ name: `Wine ${i}`, bottles: 1, orders: 1 }));
    const email = buildPartnerSummaryEmail({ orders, wines, name: 'x', day: 'd' });
    expect(email.steps).toHaveLength(26);
    expect((email.steps[25] as { label: string }).label).toContain('5 more orders');
    expect(email.wines).toHaveLength(12);
    expect(email.winesMore[0]!.text).toContain('8 more wines, 8 bottles');
  });

  it('never names the distributor and states no prices', () => {
    const email = JSON.stringify(buildPartnerSummaryEmail({ orders: [order(1, 'sent')], wines: [], name: 'x', day: 'd' }));
    expect(email).not.toMatch(/City Drinks|\$|USD|AED/);
  });
});
