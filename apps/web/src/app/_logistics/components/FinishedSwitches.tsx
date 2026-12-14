'use client';

import type { ShowFinished } from '../hooks/useShowFinished';

export interface FinishedSwitchesProps {
  show: ShowFinished;
  onChange: (which: keyof ShowFinished, on: boolean) => void;
  /** How many each switch would add, when known */
  counts?: Partial<Record<keyof ShowFinished, number>>;
}

const LABELS: Record<keyof ShowFinished, string> = { delivered: 'Delivered', cancelled: 'Cancelled' };

/**
 * Two switches that bring delivered and cancelled jobs back into a list
 *
 * Both start off, so a logistics list shows live work only.
 *
 * @example
 *   <FinishedSwitches show={show} onChange={setShow} counts={{ delivered: 67, cancelled: 6 }} />
 */
const FinishedSwitches = ({ show, onChange, counts }: FinishedSwitchesProps) => (
  <div className="flex items-center gap-3">
    {(Object.keys(LABELS) as (keyof ShowFinished)[]).map((which) => {
      const on = show[which];
      return (
        <button
          key={which}
          type="button"
          role="switch"
          aria-checked={on}
          onClick={() => onChange(which, !on)}
          className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-text-muted transition-colors hover:text-text-primary"
        >
          <span
            aria-hidden
            className={`relative inline-block h-4 w-7 rounded-full transition-colors ${on ? 'bg-text-primary' : 'bg-border-muted'}`}
          >
            <span
              className={`absolute top-0.5 size-3 rounded-full bg-surface-primary shadow-sm transition-all ${on ? 'left-3.5' : 'left-0.5'}`}
            />
          </span>
          {LABELS[which]}
          {counts?.[which] !== undefined && <span className="tabular-nums opacity-70">{counts[which]}</span>}
        </button>
      );
    })}
  </div>
);

export default FinishedSwitches;
