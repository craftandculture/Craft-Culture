const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * The figure a release order is held to: what the member accepted
 *
 * Pure, so the reconciliation can be tested without a database. The chain
 * (`recalculateOrderTotals`) prices the wine's duty, margins, handling and
 * logistics off the rate card; the quote the member accepted adds what the
 * chain does not know about (the drive, a repack, an additional charge, any
 * figure staff typed over). The order is held to the accepted total and the
 * difference is carried as logistics (charges outside the wine's chain),
 * never as a reduction below the chain's own logistics.
 *
 * @example
 *   reconcileReleaseTotal({ chainTotalUsd: 310.4, chainLogisticsUsd: 20, acceptedTotalUsd: 375.4 });
 *   // { totalUsd: 375.4, logisticsUsd: 85, differenceUsd: 65 }
 *
 * @param figures - The chain's totals and the accepted total
 * @returns The order's total and logistics, and the difference
 */
const reconcileReleaseTotal = ({
  chainTotalUsd,
  chainLogisticsUsd,
  acceptedTotalUsd,
}: {
  chainTotalUsd: number;
  chainLogisticsUsd: number;
  acceptedTotalUsd: number;
}) => {
  const differenceUsd = round2(acceptedTotalUsd - chainTotalUsd);

  return {
    totalUsd: round2(acceptedTotalUsd),
    logisticsUsd: round2(chainLogisticsUsd + Math.max(0, differenceUsd)),
    differenceUsd,
  };
};

export default reconcileReleaseTotal;
