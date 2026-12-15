import type { ReactNode } from 'react';

import { OWNER_TONES, type OwnerTone, cleanOwnerName } from '@/app/_logistics/utils/ownerTones';

export interface OwnerChipProps {
  name: string;
  tone?: OwnerTone;
  /** Extra text after the name, muted: "29 lines · 48 cs" */
  detail?: ReactNode;
  size?: 'sm' | 'md';
  /** Makes the chip a toggle, e.g. to filter lines to this owner */
  onClick?: () => void;
  active?: boolean;
  title?: string;
}

/**
 * A shipment line's owner as a tinted pill, coloured per owner (see ownerTones)
 *
 * @example
 *   <OwnerChip name="Cru Wine" tone={tones.get(key)} size="sm" />
 */
const OwnerChip = ({ name, tone = OWNER_TONES[0], detail, size = 'md', onClick, active, title }: OwnerChipProps) => {
  const sizeClass = size === 'sm' ? 'gap-1 px-2 py-0.5 text-[11px]' : 'gap-1.5 px-2.5 py-1 text-xs';
  const className = `inline-flex max-w-full items-center rounded-full font-medium ring-1 ring-inset ${sizeClass} ${tone.chip} ${
    active ? 'ring-2 ring-current' : ''
  } ${onClick ? 'cursor-pointer transition-opacity hover:opacity-80' : ''}`;

  const content = (
    <>
      <span className={`size-1.5 shrink-0 rounded-full ${tone.dot}`} />
      <span className="truncate">{cleanOwnerName(name)}</span>
      {detail != null && <span className="shrink-0 font-normal tabular-nums opacity-75">{detail}</span>}
    </>
  );

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={className} aria-pressed={active} title={title}>
        {content}
      </button>
    );
  }

  return (
    <span className={className} title={title}>
      {content}
    </span>
  );
};

export default OwnerChip;
