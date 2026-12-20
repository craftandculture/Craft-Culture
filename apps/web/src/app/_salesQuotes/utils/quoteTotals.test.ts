import { describe, expect, it } from 'vitest';

import type { SalesQuoteLine } from '@/database/schema';

import prepareQuoteLine from './prepareQuoteLine';
import quoteTotals, { unitPriceUsd } from './quoteTotals';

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

describe('prepareQuoteLine', () => {
  it('shows 6 bottles of a 6-pack as 1 case on a case quote', () => {
    const prepared = prepareQuoteLine(line({ qty: 6 }), 'case');

    expect(prepared.qty).toBe(1);
    expect(prepared.maxUnits).toBe(4);
    expect(prepared.unit).toBe('case');
    expect(prepared.repack).toBe(false);
  });

  it('rounds a part case down to whole cases on a case quote', () => {
    expect(prepareQuoteLine(line({ qty: 9 }), 'case').qty).toBe(1);
    expect(prepareQuoteLine(line({ qty: 5 }), 'case').qty).toBe(0);
  });

  it('keeps bottles on a bottle quote and flags a part case as a repack', () => {
    const prepared = prepareQuoteLine(line({ qty: 9 }), 'bottle');

    expect(prepared.qty).toBe(9);
    expect(prepared.repack).toBe(true);
  });

  it('counts single bottles as bottles on a case quote', () => {
    const prepared = prepareQuoteLine(line({ pack: 1, avail: 5, qty: 3 }), 'case');

    expect(prepared.qty).toBe(3);
    expect(prepared.unit).toBe('bottle');
  });
});

describe('unitPriceUsd', () => {
  it('prices a case from the catalogue case price where there is one', () => {
    expect(unitPriceUsd(line({ cusd: 590 }), 'case')).toBe(590);
    expect(unitPriceUsd(line(), 'case')).toBe(600);
    expect(unitPriceUsd(line({ cusd: 590 }), 'bottle')).toBe(100);
  });
});

describe('quoteTotals', () => {
  it('values a case quote at cases times the case price', () => {
    const totals = quoteTotals([line({ qty: 12 })], 'case');

    expect(totals.usd).toBe(1200);
    expect(totals.bottles).toBe(24);
  });

  it('values a bottle quote at bottles times the bottle price', () => {
    expect(quoteTotals([line({ qty: 9, busd: 101.5 })], 'bottle').usd).toBe(913.5);
  });

  it('leaves sold-out lines and open offers out of the value', () => {
    const totals = quoteTotals(
      [line({ qty: 6, oos: true }), line({ qty: 0 }), line({ qty: 6 })],
      'case',
    );

    expect(totals.usd).toBe(600);
    expect(totals.bottles).toBe(48);
  });
});
