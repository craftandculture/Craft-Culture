/**
 * One colour per owner on a shipment, so a line's owner reads at a glance
 *
 * The summary bar, the items table and the assign dialog all colour an owner
 * the same way: the shipment's own owner takes the first tone, then each other
 * owner in the order their first line appears. Ordered rather than hashed, so
 * two owners on one invoice can never land on the same colour.
 *
 * Classes are written out in full so Tailwind keeps them.
 */
export const OWNER_TONES = [
  {
    chip: 'bg-sky-50 text-sky-800 ring-sky-200 dark:bg-sky-900/30 dark:text-sky-200 dark:ring-sky-800',
    dot: 'bg-sky-500',
  },
  {
    chip: 'bg-amber-50 text-amber-900 ring-amber-200 dark:bg-amber-900/30 dark:text-amber-200 dark:ring-amber-800',
    dot: 'bg-amber-500',
  },
  {
    chip: 'bg-violet-50 text-violet-800 ring-violet-200 dark:bg-violet-900/30 dark:text-violet-200 dark:ring-violet-800',
    dot: 'bg-violet-500',
  },
  {
    chip: 'bg-rose-50 text-rose-800 ring-rose-200 dark:bg-rose-900/30 dark:text-rose-200 dark:ring-rose-800',
    dot: 'bg-rose-500',
  },
  {
    chip: 'bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-200 dark:ring-emerald-800',
    dot: 'bg-emerald-500',
  },
  {
    chip: 'bg-indigo-50 text-indigo-800 ring-indigo-200 dark:bg-indigo-900/30 dark:text-indigo-200 dark:ring-indigo-800',
    dot: 'bg-indigo-500',
  },
  {
    chip: 'bg-orange-50 text-orange-900 ring-orange-200 dark:bg-orange-900/30 dark:text-orange-200 dark:ring-orange-800',
    dot: 'bg-orange-500',
  },
  {
    chip: 'bg-fuchsia-50 text-fuchsia-800 ring-fuchsia-200 dark:bg-fuchsia-900/30 dark:text-fuchsia-200 dark:ring-fuchsia-800',
    dot: 'bg-fuchsia-500',
  },
] as const;

export type OwnerTone = (typeof OWNER_TONES)[number];

/** The merge tool renames a retired partner "X (merged into Y)"; people only need X */
export const cleanOwnerName = (name: string) => {
  let clean = name;
  let previous = '';
  while (clean !== previous) {
    previous = clean;
    clean = clean.replace(/\s*\(merged into .*\)\s*$/i, '').trim();
  }
  return clean;
};

/** Whether a partner record was retired by a merge */
export const isMergedPartnerName = (name: string | null | undefined) => !!name && /\(merged into /i.test(name);

/**
 * The owner a line belongs to: its own override, else the shipment's owner ('')
 *
 * An override naming the shipment's own owner is the same owner, not a second one.
 */
export const ownerKeyOf = (
  item: { overrideOwnerId?: string | null },
  shipmentPartnerId: string | null | undefined,
) => (item.overrideOwnerId && item.overrideOwnerId !== shipmentPartnerId ? item.overrideOwnerId : '');

/**
 * A tone for every owner on the shipment, keyed by `ownerKeyOf`
 *
 * @example
 *   const tones = buildOwnerTones(items, shipment.partnerId);
 *   tones.get(ownerKeyOf(item, shipment.partnerId));
 */
export const buildOwnerTones = (
  items: { overrideOwnerId?: string | null }[],
  shipmentPartnerId: string | null | undefined,
) => {
  const keys = [''];
  for (const item of items) {
    const key = ownerKeyOf(item, shipmentPartnerId);
    if (!keys.includes(key)) keys.push(key);
  }
  return new Map<string, OwnerTone>(keys.map((key, index) => [key, OWNER_TONES[index % OWNER_TONES.length]!]));
};
