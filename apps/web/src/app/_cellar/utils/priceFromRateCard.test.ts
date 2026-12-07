import { describe, expect, it } from 'vitest';

import { calculatePCOChain } from '@/lib/pricing/pricingEngine';

import priceFromRateCard, { type ReleaseRateCard } from './priceFromRateCard';

/* The house card as Sophie set it out, 7 December 2026 */
const card: ReleaseRateCard = {
  version: 'v-test',
  dutyPct: 15,
  vatPct: 5,
  distributorMarginPct: 7.5,
  distributorPerBottle: 0,
  distributorLogisticsAed: 5,
  ccMarginPct: 5,
  transferPerBottle: 2.5,
  repackPerCase: 0,
  deliveryFlat: 50,
  deliveryPerCase: 10,
};

describe('priceFromRateCard', () => {
  it('charges each step on the running total, as The Bottle Store does', () => {
    const quote = priceFromRateCard(card, {
      bottles: 1,
      cases: 1,
      repackCases: 0,
      goodsValueUsd: 100,
    });

    // 100 ÷ 0.95 − 100
    expect(quote.ccMarginUsd).toBe(5.26);
    expect(quote.transferUsd).toBe(2.5);
    // 15% of the C&C price (107.76), not of the wine
    expect(quote.dutyUsd).toBe(16.16);
    // AED 5 at 3.6725, replacing the call-out and per-case delivery
    expect(quote.deliveryUsd).toBe(1.36);
    expect(quote.distributorMarginUsd).toBe(10.16);
    expect(quote.vatUsd).toBe(6.77);
    // Everything above the wine, rounded once
    expect(quote.totalUsd).toBe(42.22);
  });

  it('equals the order the release raises, line by line', () => {
    const lines = [
      { bottles: 6, value: 6 * 87.49 },
      { bottles: 1, value: 236.47 },
      { bottles: 3, value: 3 * 58.68 },
    ];
    const variables = {
      ccMarginPercent: 5,
      importDutyPercent: 15,
      transferCostPercent: 0,
      distributorMarginPercent: 7.5,
      vatPercent: 5,
      handlingPerBottleUsd: 2.5,
      distributorLogisticsPerBottleUsd: 5 / 3.6725,
    };
    const goods = lines.reduce((sum, line) => sum + line.value, 0);
    const order = lines.reduce(
      (sum, line) => sum + calculatePCOChain(line.value, variables, line.bottles).finalPriceUsd,
      0,
    );

    const quote = priceFromRateCard(card, {
      bottles: 10,
      cases: 3,
      repackCases: 0,
      goodsValueUsd: goods,
    });

    expect(quote.totalUsd).toBe(Math.round((order - goods) * 100) / 100);
  });

  it('charges the delivery call-out only on a card without distributor logistics', () => {
    const quote = priceFromRateCard(
      { ...card, distributorLogisticsAed: 0 },
      { bottles: 12, cases: 2, repackCases: 0, goodsValueUsd: 1200 },
    );

    expect(quote.deliveryUsd).toBe(70);
  });
});
