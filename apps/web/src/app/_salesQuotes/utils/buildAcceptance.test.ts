import { describe, expect, it } from 'vitest';

import type { SalesQuoteLine, SalesQuoteOptions } from '@/database/schema';

import buildAcceptance, { acceptRefusal } from './buildAcceptance';

const line = (over: Partial<SalesQuoteLine> = {}): SalesQuoteLine => ({
  lwin18: '1012781-2012-06-00750',
  wine: 'Chateau Margaux',
  vintage: '2012',
  size: 75,
  pack: 6,
  avail: 24,
  qty: 0,
  busd: 100,
  region: 'Bordeaux',
  ...over,
});

const input = (lines: { idx: number; units: number }[]) => ({ name: 'Sam Lee', company: 'TBS', lines });
const now = new Date('2026-12-20T08:00:00Z');

describe('buildAcceptance', () => {
  it('records bottles and values a bottle quote from the stored price', () => {
    const result = buildAcceptance({ lines: [line()], options: {} }, input([{ idx: 0, units: 9 }]), now);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.acceptance.lines[0]?.bottles).toBe(9);
    expect(result.acceptance.totalUsd).toBe(900);
    expect(result.acceptance.acceptedBy).toBe('Sam Lee, TBS');
  });

  it('turns cases into bottles on a case quote and values cases at the case price', () => {
    const result = buildAcceptance(
      { lines: [line({ cusd: 590 })], options: { orderUnit: 'case' } },
      input([{ idx: 0, units: 2 }]),
      now,
    );

    expect(result.ok && result.acceptance.lines[0]?.bottles).toBe(12);
    expect(result.ok && result.acceptance.totalUsd).toBe(1180);
  });

  it('refuses more than is on offer, a sold-out line, and a line not on the quote', () => {
    expect(buildAcceptance({ lines: [line()], options: {} }, input([{ idx: 0, units: 25 }]), now).ok).toBe(false);
    expect(buildAcceptance({ lines: [line({ oos: true })], options: {} }, input([{ idx: 0, units: 1 }]), now).ok).toBe(false);
    expect(buildAcceptance({ lines: [line()], options: {} }, input([{ idx: 3, units: 1 }]), now).ok).toBe(false);
    expect(
      buildAcceptance({ lines: [line()], options: {} }, input([{ idx: 0, units: 1 }, { idx: 0, units: 1 }]), now).ok,
    ).toBe(false);
  });
});

describe('acceptRefusal', () => {
  const quote = (over: { status?: 'draft' | 'published' | 'archived'; validUntil?: string | null; options?: SalesQuoteOptions } = {}) => ({
    status: over.status ?? ('published' as const),
    validUntil: over.validUntil === undefined ? '2026-12-31' : over.validUntil,
    lines: [line()],
    options: over.options ?? {},
  });

  it('accepts a live quote', () => {
    expect(acceptRefusal(quote(), '2026-12-20')).toBeNull();
  });

  it('refuses an archived, expired, lost or already-drafted quote', () => {
    expect(acceptRefusal(quote({ status: 'archived' }), '2026-12-20')).not.toBeNull();
    expect(acceptRefusal(quote({ validUntil: '2026-12-19' }), '2026-12-20')).toContain('expired');
    expect(acceptRefusal(quote({ options: { lost: { at: '', by: null, reason: 'x' } } }), '2026-12-20')).not.toBeNull();
    expect(
      acceptRefusal(
        quote({ options: { zohoDraft: { salesOrderId: '1', salesOrderNumber: 'SO-1', at: '', by: null, held: true } } }),
        '2026-12-20',
      ),
    ).toContain('already');
  });
});
