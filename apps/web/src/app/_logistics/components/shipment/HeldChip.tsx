import { IconLock } from '@tabler/icons-react';

export interface HeldChipProps {
  size?: 'sm' | 'md';
  /** Extra text after "Held", e.g. a count */
  label?: string;
}

/**
 * Marks wine held for its owner: received into their stock, never listed for sale
 *
 * Sits beside the owner's chip, so "whose" and "can we sell it" read together.
 *
 * @example
 *   {isHeld && <HeldChip size="sm" />}
 */
const HeldChip = ({ size = 'md', label = 'Held for owner' }: HeldChipProps) => (
  <span
    className={`inline-flex shrink-0 items-center rounded-full bg-zinc-100 font-medium text-zinc-800 ring-1 ring-inset ring-zinc-400 dark:bg-zinc-800 dark:text-zinc-100 dark:ring-zinc-500 ${
      size === 'sm' ? 'gap-1 px-2 py-0.5 text-[11px]' : 'gap-1.5 px-2.5 py-1 text-xs'
    }`}
    title="Held for owner: goes into their stock but is never listed for sale"
  >
    <IconLock className={size === 'sm' ? 'size-3' : 'size-3.5'} stroke={2} />
    {label}
  </span>
);

export default HeldChip;
