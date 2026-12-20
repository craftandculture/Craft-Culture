const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * Whether a sale earned less commission than agreed, and by how much
 *
 * Commission on a consignment sale is the remainder: the sale less what the
 * owner is owed. A sale below the floor therefore earns less than the agreed
 * rate, and one below what the owner is owed earns less than nothing. Both
 * are recorded as they happened, with the realised rate and a note saying
 * what was lost, rather than the agreed rate sitting beside a smaller amount.
 *
 * @example
 *   describeCommissionShortfall({ agreedPct: 10, saleTotalUsd: 100, commissionUsd: 5 });
 *   // { realisedPct: 5, shortfallUsd: 5, belowOwed: false, note: 'Commission shortfall: …' }
 *   describeCommissionShortfall({ agreedPct: 5, saleTotalUsd: 100, commissionUsd: 5 }); // null
 *
 * @param sale - The agreed rate, the sale's total and the commission it left
 * @returns The shortfall, or null when the agreed rate was earned
 */
const describeCommissionShortfall = ({
  agreedPct,
  saleTotalUsd,
  commissionUsd,
}: {
  agreedPct: number;
  saleTotalUsd: number;
  commissionUsd: number;
}) => {
  const realisedPct =
    saleTotalUsd > 0 ? round2((commissionUsd / saleTotalUsd) * 100) : 0;
  const belowOwed = commissionUsd < 0;

  // Half a hundredth of a percent is rounding, not a shortfall
  if (!belowOwed && realisedPct >= agreedPct - 0.005) return null;

  const shortfallUsd = round2((saleTotalUsd * agreedPct) / 100 - commissionUsd);

  return {
    realisedPct,
    shortfallUsd,
    belowOwed,
    note:
      `Commission shortfall: agreed ${agreedPct}%, realised ${realisedPct}% ` +
      `(USD ${commissionUsd.toFixed(2)} on USD ${saleTotalUsd.toFixed(2)}, ` +
      `USD ${shortfallUsd.toFixed(2)} below the agreed rate` +
      (belowOwed ? '; sold below what the owner is owed' : '') +
      ')',
  };
};

export default describeCommissionShortfall;
