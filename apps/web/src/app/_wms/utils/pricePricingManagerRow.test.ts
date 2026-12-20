import { describe, expect, it } from 'vitest';

import pricePricingManagerRow, {
  casePrice,
  logisticsPerBottle,
} from './pricePricingManagerRow';
import PRICE_LIST_RATES from '../constants/priceListRates';

const price = (row: Parameters<typeof pricePricingManagerRow>[0]) =>
  pricePricingManagerRow(row, PRICE_LIST_RATES);

describe('pricePricingManagerRow', () => {
  it('rounds landed and In Bond to the cent before dividing again', () => {
    // 100.004 + 2.5 = 102.504 → 102.50; / 0.9 = 113.888… → 113.89
    const row = price({ category: 'Wine', importPricePerBottle: 100.004, ownerPcPct: 20 });

    expect(row.landed).toBe(102.5);
    expect(row.inBond).toBe(113.89);
    // PC from the rounded In Bond: 113.89 / 0.8 = 142.3625 → 142.36
    expect(row.sellPrice).toBe(142.36);
  });

  it('gives spirits no live freight, no fallback and no PC on top', () => {
    const row = price({
      category: 'Spirits',
      importPricePerBottle: 100,
      systemLogistics: 14,
      isCraftCulture: 1,
      sellMarginPct: 30,
      ownerPcPct: 25,
      pcMarginPct: 40,
      sellingPricePerBottle: 999,
    });

    expect(row.logistics).toBe(0);
    expect(row.landed).toBe(102.5);
    expect(row.inBond).toBe(146.43);
    // One sell price: PC is the In Bond price
    expect(row.sellPrice).toBe(146.43);
    expect(row.pcPct).toBeNull();
  });

  it('lets a typed per-line logistics figure reach a spirit', () => {
    expect(
      logisticsPerBottle({ category: 'RTD', lineLogistics: 3, systemLogistics: 14 }),
    ).toBe(3);
  });

  it('applies the logistics rule: line, live freight, C&C wine fallback, nothing', () => {
    expect(logisticsPerBottle({ category: 'Wine', lineLogistics: 0, systemLogistics: 14 })).toBe(0);
    expect(logisticsPerBottle({ category: 'Wine', systemLogistics: 14 })).toBe(14);
    expect(logisticsPerBottle({ category: 'Wine', isCraftCulture: 1 })).toBe(22.5);
    expect(logisticsPerBottle({ category: null, isCraftCulture: 1 })).toBe(22.5);
    expect(logisticsPerBottle({ category: 'Wine', isCraftCulture: 0 })).toBe(0);
  });

  it("reads an owner's old per-owner PC price where no PC margin is set", () => {
    const row = price({
      category: 'Wine',
      importPricePerBottle: 100,
      ownerPcPrice: 180,
      sellingPricePerBottle: 150,
    });

    expect(row.sellPrice).toBe(180);
    // A PC margin still wins over any stored price
    expect(price({ category: 'Wine', importPricePerBottle: 100, ownerPcPrice: 180, pcMarginPct: 20 }).sellPrice).toBe(
      142.36,
    );
  });

  it('flags a stored PC price that has fallen under In Bond', () => {
    expect(
      price({ category: 'Wine', importPricePerBottle: 100, sellingPricePerBottle: 110 }).pcBelowInBond,
    ).toBe(true);
    expect(
      price({ category: 'Wine', importPricePerBottle: 100, sellingPricePerBottle: 150 }).pcBelowInBond,
    ).toBe(false);
  });
});

describe('casePrice', () => {
  it('is the bottle price to the cent times the pack', () => {
    expect(casePrice(181.214, 6)).toBe(1087.26);
    expect(casePrice(113.89, 12)).toBe(1366.68);
    expect(casePrice(50, 0)).toBe(50);
  });
});
