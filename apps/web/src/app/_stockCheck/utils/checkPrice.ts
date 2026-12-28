import type { StockCheckFinding, StockCheckInputs, StockCheckOutcome } from '../types/StockCheck';

const PRICING_MANAGER = '/platform/admin/pricing-manager';

const money = (value: number | null) =>
  value == null ? '—' : `USD ${value.toFixed(2)}`;

/**
 * Price list and Zoho: is every listed wine priced and costed?
 *
 * Never fixes anything: prices are never set by the checker. Each listed
 * holding the Pricing Manager would flag (pricingRowFlags) is reported once,
 * by its worst fault — below cost, then no cost, then no price. The Zoho
 * code clean-up is one count with a link, not a card per item.
 *
 * @param inputs - The run's loaded data
 * @returns Findings for review (never fixes)
 */
const checkPrice = (inputs: StockCheckInputs): StockCheckOutcome => {
  const findings: StockCheckFinding[] = [];

  for (const issue of inputs.pricingIssues) {
    const kind = issue.belowCost
      ? 'price-below-cost'
      : issue.noCost
        ? 'price-no-cost'
        : issue.unpriced
          ? 'price-unpriced'
          : null;
    if (!kind) continue;

    const what =
      kind === 'price-below-cost'
        ? `Sells at ${money(issue.sellPrice)} a bottle against a landed cost of ${money(issue.landed)}.`
        : kind === 'price-no-cost'
          ? 'On the price list with no cost from any source: invoice, typed import or override.'
          : 'On the price list with no private-client price.';

    findings.push({
      checkKey: kind,
      group: 'price',
      severity: kind === 'price-below-cost' ? 'red' : 'amber',
      recordKey: `${issue.lwin18}|${issue.ownerId}`,
      stockId: null,
      title:
        kind === 'price-below-cost'
          ? 'Listed at or below cost'
          : kind === 'price-no-cost'
            ? 'Listed with no cost'
            : 'Listed with no price',
      what,
      advice: 'Open the Pricing Manager and set the cost or the price.',
      actions: [{ kind: 'link', href: PRICING_MANAGER, label: 'Open Pricing Manager' }],
      context: { productName: issue.productName, lwin18: issue.lwin18, ownerName: issue.ownerName },
      fingerprint: `${issue.landed ?? ''}|${issue.sellPrice ?? ''}`,
    });
  }

  if (inputs.zohoCleanupCount) {
    findings.push({
      checkKey: 'zoho-cleanup',
      group: 'price',
      severity: 'info',
      recordKey: 'zoho-cleanup',
      stockId: null,
      title: 'Zoho code clean-up waiting',
      what: `${inputs.zohoCleanupCount} Zoho item code${inputs.zohoCleanupCount === 1 ? '' : 's'} to retire, create or correct.`,
      advice: 'Review and run them on the Zoho Codes page.',
      actions: [{ kind: 'link', href: '/platform/admin/zoho-codes', label: 'Open Zoho Codes' }],
      context: {},
      fingerprint: String(inputs.zohoCleanupCount),
    });
  }

  return { findings, fixes: [] };
};

export default checkPrice;
