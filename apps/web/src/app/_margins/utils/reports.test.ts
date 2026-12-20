import { describe, expect, it } from 'vitest';

import buildMarginReport from './buildMarginReport';
import buildStockAgeing from './buildStockAgeing';

const landed = new Map([['1012781-2012-00750', 90]]);

const line = (over: Partial<Parameters<typeof buildMarginReport>[0][number]> = {}) => ({
  invoiceNumber: 'INV-1',
  invoiceDate: '2026-12-01',
  customerName: 'TBS',
  currency: 'USD',
  sku: '1012781-2012-06-00750',
  name: 'Chateau Margaux 2012',
  quantity: 2,
  rate: 600,
  itemTotal: 1200,
  ...over,
});

describe('buildMarginReport', () => {
  it('costs a line at cases × pack × landed and takes margin on price', () => {
    const report = buildMarginReport([line()], landed);

    // 12 bottles × $90 = $1,080 against $1,200
    expect(report.total.costUsd).toBe(1080);
    expect(report.total.marginPct).toBeCloseTo(10);
    expect(report.customers[0]?.key).toBe('TBS');
    expect(report.months[0]?.key).toBe('2026-12');
  });

  it('converts AED at the peg and leaves other currencies out', () => {
    const report = buildMarginReport(
      [line({ currency: 'AED', itemTotal: 1200 * 3.6725 }), line({ currency: 'EUR' })],
      landed,
    );

    expect(report.total.revenueUsd).toBe(1200);
    expect(report.otherCurrencyLines).toBe(1);
  });

  it('keeps a line with no cost out of the margin', () => {
    const report = buildMarginReport(
      [line(), line({ invoiceNumber: 'INV-2', sku: 'GIFT-BOX', itemTotal: 500 })],
      landed,
    );

    expect(report.total.revenueUsd).toBe(1700);
    expect(report.total.noCostLines).toBe(1);
    expect(report.total.marginPct).toBeCloseTo(10);
    expect(report.invoices.find((i) => i.key === 'INV-2')?.marginPct).toBeNull();
  });
});

describe('buildStockAgeing', () => {
  const now = new Date('2026-12-20T00:00:00Z');
  const daysAgo = (n: number) => new Date(now.getTime() - n * 86400000);
  const row = (bottles: number, days: number, over: Partial<Parameters<typeof buildStockAgeing>[0][number]> = {}) => ({
    ownerId: 'o1',
    ownerName: 'Craft & Culture',
    lwin18: '1012781-2012-06-00750',
    productName: 'Chateau Margaux 2012',
    bottles,
    since: daysAgo(days),
    notForSale: false,
    ...over,
  });

  it('buckets bottles and landed value by age, and works out sell-through', () => {
    const ageing = buildStockAgeing(
      [row(6, 10), row(12, 100), row(24, 400)],
      [{ ownerId: 'o1', bottles: 42 }],
      landed,
      now,
    );
    const owner = ageing.owners[0]!;

    expect(owner.buckets.d0_90).toEqual({ bottles: 6, valueUsd: 540 });
    expect(owner.buckets.d90_180.bottles).toBe(12);
    expect(owner.buckets.d180).toEqual({ bottles: 24, valueUsd: 2160 });
    expect(owner.sellThrough).toBeCloseTo(0.5);
    expect(ageing.oldestForSale[0]?.bottles).toBe(24);
  });

  it('leaves a member’s stored wine off the oldest-for-sale list and counts uncosted bottles', () => {
    const ageing = buildStockAgeing(
      [row(24, 400, { notForSale: true }), row(6, 400, { lwin18: '9000001-2020-06-00750' })],
      [],
      landed,
      now,
    );

    expect(ageing.oldestForSale.map((r) => r.lwin18)).toEqual(['9000001-2020-06-00750']);
    expect(ageing.owners[0]?.noCostBottles).toBe(6);
  });
});
