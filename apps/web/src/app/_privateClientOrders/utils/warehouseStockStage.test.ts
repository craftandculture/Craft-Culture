import { describe, expect, it } from 'vitest';

import { advancesTo, pcoNumberInReference } from './warehouseStockStage';

describe('advancesTo', () => {
  it('moves earlier lines forward', () => {
    expect(advancesTo('confirmed', 'packed')).toBe(true);
    expect(advancesTo(null, 'packed')).toBe(true);
    expect(advancesTo('at_cc_ready_for_dispatch', 'dispatched')).toBe(true);
    expect(advancesTo('confirmed', 'dispatched')).toBe(true);
  });

  it('never moves a line backwards or onto itself', () => {
    expect(advancesTo('at_cc_ready_for_dispatch', 'packed')).toBe(false);
    expect(advancesTo('in_transit_to_distributor', 'packed')).toBe(false);
    expect(advancesTo('at_distributor', 'dispatched')).toBe(false);
    expect(advancesTo('delivered', 'dispatched')).toBe(false);
    expect(advancesTo('delivered', 'arrived')).toBe(false);
    expect(advancesTo('in_transit_to_distributor', 'arrived')).toBe(true);
  });
});

describe('pcoNumberInReference', () => {
  it('finds the PCO number in a reference', () => {
    expect(pcoNumberInReference('pco-2026-00151 Ihab')).toBe('PCO-2026-00151');
    expect(pcoNumberInReference('CONSIGNMENT_CRU')).toBeNull();
    expect(pcoNumberInReference(null)).toBeNull();
  });
});
