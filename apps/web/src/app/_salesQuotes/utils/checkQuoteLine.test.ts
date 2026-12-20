import { describe, expect, it } from 'vitest';

import checkQuoteLine from './checkQuoteLine';

describe('checkQuoteLine', () => {
  it('takes margin on the selling price, not as a mark-up', () => {
    const check = checkQuoteLine(100, 90, 100);

    expect(check.marginPct).toBeCloseTo(10);
    expect(check.belowCost).toBe(false);
  });

  it('flags a price at or under landed cost', () => {
    expect(checkQuoteLine(90, 90, null).belowCost).toBe(true);
    expect(checkQuoteLine(80, 90, null).belowCost).toBe(true);
    expect(checkQuoteLine(0, 90, null).belowCost).toBe(true);
  });

  it('says nothing about cost when the wine has none', () => {
    const check = checkQuoteLine(100, null, null);

    expect(check.landed).toBeNull();
    expect(check.marginPct).toBeNull();
    expect(check.belowCost).toBe(false);
  });

  it('flags a quoted price more than 5% from today’s In Bond', () => {
    expect(checkQuoteLine(100, null, 105).priceChanged).toBe(false);
    expect(checkQuoteLine(100, null, 106).priceChanged).toBe(true);
    expect(checkQuoteLine(100, null, 94).priceChanged).toBe(true);
    expect(checkQuoteLine(100, null, null).priceChanged).toBe(false);
  });
});
