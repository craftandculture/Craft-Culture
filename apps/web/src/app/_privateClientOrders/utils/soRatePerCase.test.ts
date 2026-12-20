import { describe, expect, it } from 'vitest';

import distributorItemView, { splitCents } from './distributorItemView';
import pcoLineBottles from './pcoLineBottles';
import pcoLinePack from './pcoLinePack';
import soRatePerCase from './soRatePerCase';

const variables = {
  ccMarginPercent: 10,
  importDutyPercent: 5,
  transferCostPercent: 0.75,
  distributorMarginPercent: 7.5,
  vatPercent: 5,
  handlingPerBottleUsd: 2.5,
  distributorLogisticsPerBottleUsd: 1,
};

describe('soRatePerCase', () => {
  it('is the price ÷ (1 − margin) plus handling on the pack, to the cent', () => {
    // 1000 ÷ 0.9 = 1111.11, + 6 × 2.50
    expect(soRatePerCase(1000, 6, variables)).toBe(1126.11);
  });

  it('still charges the handling when the line has no value', () => {
    expect(soRatePerCase(0, 6, variables)).toBe(15);
  });
});

describe('pcoLinePack', () => {
  it('takes the case size, then the LWIN18 pack, and never guesses twelve', () => {
    expect(pcoLinePack({ caseConfig: 1, lwin: '1012781-2016-06-00750' })).toBe(1);
    expect(pcoLinePack({ caseConfig: null, lwin: '1012781-2016-03-00750' })).toBe(3);
    expect(pcoLinePack({ caseConfig: null, lwin: null })).toBeNull();
  });

  it('counts a single bottle as one bottle of handling', () => {
    expect(pcoLineBottles({ quantity: 1, caseConfig: 1 })).toBe(1);
  });
});

describe('splitCents', () => {
  it('puts the rounding remainder on the last line', () => {
    expect(splitCents(100, [1, 1, 1])).toEqual([33.33, 33.33, 33.34]);
  });
});

describe('distributorItemView', () => {
  const items = [
    // A dear single bottle and a cheap six-pack
    { id: 'a', quantity: 1, caseConfig: 1, pricePerCaseUsd: 900, totalUsd: 900 },
    { id: 'b', quantity: 2, caseConfig: 6, pricePerCaseUsd: 90, totalUsd: 180 },
  ];

  it('shows each line at its sales order rate, not a share of subtotal plus logistics', () => {
    const view = distributorItemView(
      items,
      { subtotalUsd: 1230, logisticsUsd: 40, totalUsd: 1500 },
      variables,
    );
    // 900 ÷ 0.9 + 2.50; 90 ÷ 0.9 + 15
    expect(view.map((line) => line.distributorCostPerCaseUsd)).toEqual([1002.5, 115]);
    expect(view.map((line) => line.distributorCostTotalUsd)).toEqual([1002.5, 230]);
    expect(view[0]).not.toHaveProperty('pricePerCaseUsd');
  });

  it('splits the client total so the lines add up to it exactly', () => {
    const view = distributorItemView(
      items,
      { subtotalUsd: 1230, logisticsUsd: 40, totalUsd: 1500.01 },
      variables,
    );
    const sum = view.reduce((acc, line) => acc + line.clientTotalUsd, 0);
    expect(Math.round(sum * 100) / 100).toBe(1500.01);
  });
});
