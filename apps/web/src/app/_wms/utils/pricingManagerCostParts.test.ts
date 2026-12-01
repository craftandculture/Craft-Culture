import { describe, expect, it } from 'vitest';

import pricingManagerCostParts from './pricingManagerCostParts';

const lafite = { lotOwnLine: true, lotProductCost: 1304, lotLandedCost: 1314.4 };

describe('pricingManagerCostParts', () => {
  it('prices from the stock’s own invoice and locks the cell', () => {
    const cost = pricingManagerCostParts({ ...lafite, importPricePerBottle: 700 });

    expect(cost.importPricePerBottle).toBe(1304);
    expect(cost.importFromInvoice).toBe(true);
  });

  it('lets an owner on commission price from a typed import', () => {
    const cost = pricingManagerCostParts({ ...lafite, importPricePerBottle: 700, ownerOnCommission: true });

    expect(cost.importPricePerBottle).toBe(700);
    expect(cost.importFromInvoice).toBe(false);
    expect(cost.systemLogistics).toBe(10.4);
  });

  it('keeps the invoice for an owner on commission until a price is typed, unlocked', () => {
    const cost = pricingManagerCostParts({ ...lafite, importPricePerBottle: null, ownerOnCommission: true });

    expect(cost.importPricePerBottle).toBe(1304);
    expect(cost.importFromInvoice).toBe(false);
  });
});
