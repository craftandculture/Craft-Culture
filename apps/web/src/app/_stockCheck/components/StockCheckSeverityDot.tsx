import type { StockCheckSeverity } from '../types/StockCheck';

export interface StockCheckSeverityDotProps {
  severity: StockCheckSeverity;
}

const TONE: Record<StockCheckSeverity, string> = {
  red: 'bg-red-500',
  amber: 'bg-amber-500',
  info: 'bg-text-muted/40',
};

/**
 * A small dot for a finding's severity: red costs money or sells the wrong
 * wine, amber is data to put right, grey is for information
 *
 * @example
 *   <StockCheckSeverityDot severity="red" />
 */
const StockCheckSeverityDot = ({ severity }: StockCheckSeverityDotProps) => (
  <span
    aria-label={severity === 'red' ? 'Urgent' : severity === 'amber' ? 'To put right' : 'For information'}
    className={`inline-block h-2 w-2 flex-none rounded-full ${TONE[severity]}`}
  />
);

export default StockCheckSeverityDot;
