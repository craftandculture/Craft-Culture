import { describe, expect, it } from 'vitest';

import generateLabelZpl from './generateLabelZpl';

const base = {
  barcode: 'PLT-X',
  productName: 'Manda Huevos',
  lwin18: '1518834-2018-01-00750',
  labelType: 'pallet' as const,
  palletCaseCount: 3,
};

describe('generateLabelZpl pallet unit', () => {
  it('says Bottles for a pack of one', () => {
    expect(generateLabelZpl({ ...base, packSize: '1x75cl' }).includes('| 3 Bottles |')).toBe(true);
  });

  it('says Cases for a real case', () => {
    expect(generateLabelZpl({ ...base, packSize: '6x75cl' }).includes('| 3 Cases |')).toBe(true);
  });
});
