/**
 * The groups the shipments list is ordered into by default, most urgent first
 *
 * Kept free of database imports so the page can label the groups; the
 * matching SQL is `shipmentPrioritySql`, which decides which group a shipment
 * is in, so the list's order and its headings cannot disagree.
 */
export const SHIPMENT_PRIORITY_GROUPS = [
  { key: 'now', label: 'Needs you now', hint: 'Late, or no news for 48 hours' },
  { key: 'week', label: 'This week', hint: 'Ships or arrives in the next 7 days' },
  { key: 'way', label: 'On the way', hint: 'Soonest arrival first' },
  { key: 'warehouse', label: 'At the warehouse', hint: 'Being received' },
  { key: 'draft', label: 'Drafts and quotes', hint: 'Not booked yet' },
  { key: 'done', label: 'Delivered', hint: 'Latest first' },
  { key: 'cancelled', label: 'Cancelled', hint: 'Latest first' },
] as const;

export type ShipmentPriorityGroup = (typeof SHIPMENT_PRIORITY_GROUPS)[number]['key'];
