const FIELD_LABELS: Record<string, string> = {
  importPricePerBottle: 'Import price',
  costOverridePerBottle: 'Cost override',
  logisticsPerBottle: 'Logistics',
  transferPricePerBottle: 'Transfer fee',
  sellingPricePerBottle: 'Private client price',
  sellMarginPct: 'Sell margin',
  b2bMarginPct: 'B2B margin',
  pcMarginPct: 'Private client margin',
  inbondMarginPct: 'In-bond margin',
  ownerPcPrice: 'Owner private client price',
  released: 'Price list release',
  marginTiers: 'Margin tiers',
};

export interface PricingChangeInput {
  scope: string;
  field: string;
  oldValue: number | null;
  newValue: number | null;
  note: string | null;
}

/**
 * Put a pricing history entry into words
 *
 * Percentages read as `10% → 12.5%`, prices as `USD 120.00 → USD 123.45`. A
 * rate that had never been set reads as "default", because the owner was then
 * priced at the house rate rather than at nothing.
 *
 * @example
 *   describePricingChange({ scope: 'owner_rates', field: 'inbondMarginPct', oldValue: 10, newValue: 12.5, note: null });
 *   // { label: 'In-bond margin', change: '10% → 12.5%' }
 *
 * @param entry - The history entry
 * @returns A label and the change, for display
 */
const describePricingChange = (entry: PricingChangeInput) => {
  const label = FIELD_LABELS[entry.field] ?? entry.field;

  if (entry.field === 'released') {
    return {
      label,
      change: entry.newValue === 1 ? 'Released' : 'Release cleared',
    };
  }

  if (entry.scope === 'bands' || entry.scope === 'bulk') {
    return { label, change: entry.note ?? '' };
  }

  const isPct = entry.field.endsWith('Pct');
  const blank = entry.scope === 'owner_rates' ? 'default' : 'none';
  const show = (value: number | null) =>
    value == null
      ? blank
      : isPct
        ? `${Number(value.toFixed(2))}%`
        : `USD ${value.toFixed(2)}`;

  return { label, change: `${show(entry.oldValue)} → ${show(entry.newValue)}` };
};

export default describePricingChange;
