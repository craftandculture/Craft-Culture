import { describe, expect, it } from 'vitest';

import reconcileReleaseTotal from './reconcileReleaseTotal';

describe('reconcileReleaseTotal', () => {
  it('holds the order to the accepted total, the extra charges in logistics', () => {
    // Chain $310.40; the member accepted $375.40 with a $40 drive and a $25 repack
    expect(
      reconcileReleaseTotal({ chainTotalUsd: 310.4, chainLogisticsUsd: 20, acceptedTotalUsd: 375.4 }),
    ).toEqual({ totalUsd: 375.4, logisticsUsd: 85, differenceUsd: 65 });
  });

  it('never takes logistics below the chain when the quote was lowered by hand', () => {
    expect(
      reconcileReleaseTotal({ chainTotalUsd: 310.4, chainLogisticsUsd: 20, acceptedTotalUsd: 300 }),
    ).toEqual({ totalUsd: 300, logisticsUsd: 20, differenceUsd: -10.4 });
  });
});
