import type { AgreedPrice } from '../data/getAgreedPerBottle';

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * What C&C owes a partner for consignment wine it sold, and on what basis
 *
 * The price agreed with the owner first: their agreed price (EUR, say) at the
 * FX it was agreed at, held on their offer as a USD figure. Otherwise the
 * Pricing Manager's landed cost, which includes C&C's own freight and so is
 * only the fallback. Commission is the sale less what is owed; below zero,
 * C&C sold the wine for less than it owes, and the note says so.
 *
 * @example
 *   describePartnerOwed({ orderNumber: 'CP-1', bottles: 6, saleAmountUsd: 300,
 *     landedPerBottle: 50, agreed: { perBottleUsd: 46.72, perBottleLocal: 40,
 *     currency: 'EUR', fxRate: 1.168, mandateNumber: 'SM-9' } });
 *   // { known: true, perBottle: 46.72, owed: 280.32, commission: 19.68, … }
 *
 * @param params - The sale, the bottles, the landed cost and any agreed price
 * @returns What is owed, the commission, and the note for the settlement
 */
const describePartnerOwed = ({
  orderNumber,
  bottles,
  saleAmountUsd,
  landedPerBottle,
  agreed,
}: {
  orderNumber: string;
  bottles: number;
  saleAmountUsd: number;
  landedPerBottle: number | null;
  agreed: AgreedPrice | null;
}) => {
  const useAgreed = !!agreed && agreed.perBottleUsd > 0;
  const perBottle = useAgreed
    ? agreed.perBottleUsd
    : landedPerBottle !== null && landedPerBottle > 0
      ? landedPerBottle
      : 0;
  const known = perBottle > 0;
  const owed = known ? round2(perBottle * bottles) : 0;
  const commission = round2(saleAmountUsd - owed);
  const negative = known && commission < 0;

  const basisText = useAgreed
    ? `owed at the agreed price USD ${perBottle.toFixed(2)} a bottle` +
      (agreed.currency !== 'USD' && agreed.perBottleLocal && agreed.fxRate
        ? ` (${agreed.currency} ${agreed.perBottleLocal.toFixed(2)} at ${agreed.fxRate}, ${agreed.mandateNumber})`
        : ` (${agreed.mandateNumber})`)
    : `owed at landed cost USD ${perBottle.toFixed(2)} a bottle`;

  const note = [
    `Cellar purchase ${orderNumber}`,
    basisText,
    negative
      ? `SOLD BELOW WHAT IS OWED: sale USD ${saleAmountUsd.toFixed(2)}, owed USD ${owed.toFixed(2)}, commission USD ${commission.toFixed(2)}`
      : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return {
    known,
    perBottle,
    owed,
    commission,
    negative,
    basis: useAgreed ? ('agreed' as const) : ('landed' as const),
    note,
  };
};

export default describePartnerOwed;
