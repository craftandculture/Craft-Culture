import { describe, expect, it } from 'vitest';

import describeCommissionShortfall from './describeCommissionShortfall';
import describePartnerOwed from './describePartnerOwed';

describe('describeCommissionShortfall', () => {
  it('is null when the agreed rate was earned', () => {
    expect(describeCommissionShortfall({ agreedPct: 5, saleTotalUsd: 100, commissionUsd: 5 })).toBeNull();
  });

  it('records the realised rate and what was lost', () => {
    const shortfall = describeCommissionShortfall({ agreedPct: 10, saleTotalUsd: 100, commissionUsd: 5 });
    expect(shortfall?.realisedPct).toBe(5);
    expect(shortfall?.shortfallUsd).toBe(5);
    expect(shortfall?.belowOwed).toBe(false);
  });

  it('flags a sale below what the owner is owed', () => {
    const shortfall = describeCommissionShortfall({ agreedPct: 5, saleTotalUsd: 100, commissionUsd: -4 });
    expect(shortfall?.belowOwed).toBe(true);
    expect(shortfall?.note).toContain('sold below what the owner is owed');
  });
});

describe('describePartnerOwed', () => {
  const agreed = {
    perBottleUsd: 46.72,
    perBottleLocal: 40,
    currency: 'EUR',
    fxRate: 1.168,
    mandateNumber: 'SM-0009',
  };

  it('owes the agreed price at its FX ahead of landed', () => {
    const owed = describePartnerOwed({ orderNumber: 'CP-1', bottles: 6, saleAmountUsd: 300, landedPerBottle: 50, agreed });
    expect(owed).toMatchObject({ basis: 'agreed', perBottle: 46.72, owed: 280.32, commission: 19.68, negative: false });
    expect(owed.note).toContain('EUR 40.00 at 1.168');
  });

  it('falls back to landed, and flags a sale below what is owed', () => {
    const owed = describePartnerOwed({ orderNumber: 'CP-2', bottles: 6, saleAmountUsd: 280, landedPerBottle: 50, agreed: null });
    expect(owed).toMatchObject({ basis: 'landed', owed: 300, commission: -20, negative: true });
    expect(owed.note).toContain('SOLD BELOW WHAT IS OWED');
  });

  it('owes nothing yet when neither is known', () => {
    expect(describePartnerOwed({ orderNumber: 'CP-3', bottles: 6, saleAmountUsd: 280, landedPerBottle: null, agreed: null }).known).toBe(false);
  });
});
