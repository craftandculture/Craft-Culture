'use client';

export interface CellarStatusDotProps {
  /**
   * attention = the screen's single accent, for anything the member should
   * act on or know is held; neutral for every ordinary state
   */
  tone?: 'neutral' | 'attention';
  title?: string;
  className?: string;
}

/**
 * A member-facing status: a small dot and muted text, never a solid pill
 *
 * Cellar screens keep to one accent, so status reads as quiet text with a
 * dot. Uses theme tokens only, so it holds up in dark mode.
 *
 * @example
 *   <CellarStatusDot tone="attention">Action needed</CellarStatusDot>
 */
const CellarStatusDot = ({
  tone = 'neutral',
  title,
  className,
  children,
}: React.PropsWithChildren<CellarStatusDotProps>) => (
  <span
    title={title}
    className={`text-text-muted inline-flex items-center gap-1.5 text-[11px] font-medium ${className ?? ''}`}
  >
    <span
      aria-hidden
      className={`size-1.5 shrink-0 rounded-full ${
        tone === 'attention' ? 'bg-text-warning' : 'bg-text-muted/60'
      }`}
    />
    {children}
  </span>
);

export default CellarStatusDot;
