import { describe, expect, it, vi } from 'vitest';

vi.mock('../constants/coterieAccount', () => ({
  default: { customerCode: 'CRACU', siteCode: 'CV', defermentCode: 'CRACU' },
}));

import buildVisionPreAdvice, { type VisionPreAdviceInput } from './buildVisionPreAdvice';

const now = new Date('2027-01-05T09:30:15Z');

const purchase = (): VisionPreAdviceInput => ({
  type: 'PUR',
  poNumber: 'SHP-2027-0001',
  poDate: now,
  expectedDeliveryDate: new Date('2027-01-12T00:00:00Z'),
  supplier: {
    name: 'Domaine Example',
    contactName: 'Marie Dupont',
    line1: '3 Rue des Vignes',
    town: 'Beaune',
    postcode: '21200',
    country: 'FR',
    phone: '+33 3 80 00 00 00',
  },
  lines: [
    {
      lwin18: '1012345-2018-06-00750',
      description: 'Domaine Example, Beaune 1er Cru 2018',
      brand: 'Domaine Example',
      vintage: 2018,
      bottlesPerCase: 6,
      bottleSizeMl: 750,
      cases: 5,
      singles: 0,
      costPerCase: 270,
      currency: 'EUR',
      reserveCustomer: 'PC1005',
    },
    {
      lwin18: '1098765-0000-01-01500',
      description: 'Champagne Example NV Magnum',
      brand: 'Champagne Example',
      vintage: null,
      bottlesPerCase: 1,
      bottleSizeMl: 1500,
      cases: 2,
      singles: 0,
      costPerCase: 95.5,
      currency: 'EUR',
    },
  ],
});

describe('buildVisionPreAdvice', () => {
  it('writes a purchase pre-advice Vision can read', () => {
    const { xml, fileName, problems } = buildVisionPreAdvice(purchase(), now);

    expect(problems).toEqual([]);
    expect(fileName).toBe('PA270105_093015.CRACU');
    expect(xml).toContain('<PREADVICES>');
    expect(xml).toContain('<DeliveryType>PUR</DeliveryType>');
    expect(xml).toContain('<ExpectedDeliveryDate>12/01/2027</ExpectedDeliveryDate>');
    expect(xml).toContain('<ExpectedNoOfLines>2</ExpectedNoOfLines>');
    expect(xml).toContain('<ExpectedNoOfCases>7</ExpectedNoOfCases>');
    expect(xml).toContain('<ProductCode>101234520180600750</ProductCode>');
    expect(xml).toContain('<ReserveCustomerDetail>PC1005</ReserveCustomerDetail>');
    expect(xml).toContain('<SingleSize>1.5000</SingleSize>');
    expect(xml).toContain('<ProductCostPerUnit>95.50</ProductCostPerUnit>');
    expect(xml).toContain('<Vintage>NV</Vintage>');
    expect(xml).toContain('<SupplierTelephone>+33380000000</SupplierTelephone>');
    expect(xml).not.toMatch(/<(\w+)><\/\1>/);
  });

  it('refuses a dashed member reference as a reserve code', () => {
    const advice = purchase();
    advice.lines[0]!.reserveCustomer = 'PC-1005';

    const { xml, problems } = buildVisionPreAdvice(advice, now);

    expect(xml).toBeNull();
    expect(problems[0]).toMatch(/reserve code "PC-1005"/);
  });

  it('needs the producer, which excise warehouses use for duty relief', () => {
    const advice = purchase();
    advice.lines[1]!.brand = ' ';

    expect(buildVisionPreAdvice(advice, now).problems).toEqual(['Line 2: producer (brand) is missing.']);
  });
});
