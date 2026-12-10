import { describe, expect, it } from 'vitest';

import describeStockQuantity, { isSinglePack } from './describeStockQuantity';

describe('describeStockQuantity', () => {
  it('names a pack of one as bottles', () => {
    const q = describeStockQuantity(3, 1);
    expect(q.isSingle).toBe(true);
    expect(q.short).toBe('3 btl');
    expect(q.long).toBe('3 bottles');
    expect(q.bottles).toBe(3);
  });

  it('names a real case as cases, with its bottles', () => {
    const q = describeStockQuantity(3, 6);
    expect(q.isSingle).toBe(false);
    expect(q.short).toBe('3 cs');
    expect(q.long).toBe('3 cases');
    expect(q.bottles).toBe(18);
  });

  it('agrees in number for one', () => {
    expect(describeStockQuantity(1, 1).long).toBe('1 bottle');
    expect(describeStockQuantity(1, 12).long).toBe('1 case');
    expect(describeStockQuantity(0, 1).long).toBe('0 bottles');
  });

  it('treats an unknown pack as a case, never a single', () => {
    expect(isSinglePack(null)).toBe(false);
    expect(isSinglePack(undefined)).toBe(false);
    const q = describeStockQuantity(2, null);
    expect(q.short).toBe('2 cs');
    expect(q.bottles).toBeNull();
  });
});
