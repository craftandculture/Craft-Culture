import { describe, expect, it } from 'vitest';

import generateStockPalletLabelZpl from './generateStockPalletLabelZpl';

const base = {
  productName: 'Escoces Volante, Manda Huevos Tinto',
  lwin18: '1518834-2018-01-00750',
  packSize: '1x75cl',
  ownerName: 'C&C',
  quantityCases: 3,
};

describe('generateStockPalletLabelZpl unit', () => {
  it('prints BOTTLES for a single-bottle row', () => {
    const zpl = generateStockPalletLabelZpl({ ...base, caseConfig: 1 });
    expect(zpl.includes('^FDBOTTLES^FS')).toBe(true);
    expect(zpl.includes('^FDCASES^FS')).toBe(false);
  });

  it('prints CASES for a case row and when the pack is unknown', () => {
    expect(generateStockPalletLabelZpl({ ...base, caseConfig: 6 }).includes('^FDCASES^FS')).toBe(true);
    expect(generateStockPalletLabelZpl(base).includes('^FDCASES^FS')).toBe(true);
  });
});
