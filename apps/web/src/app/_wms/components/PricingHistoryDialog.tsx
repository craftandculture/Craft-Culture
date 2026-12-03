'use client';

import { useState } from 'react';

import PricingChangeList from './PricingChangeList';

export interface PricingHistoryDialogProps {
  /** The owner picked on the Pricing Manager, if any */
  ownerId?: string | null;
  ownerName?: string | null;
  onClose: () => void;
}

const WINDOWS = [7, 30, 90, 365] as const;

/**
 * Every recorded change to prices and rates, newest first
 *
 * Opened from the Pricing Manager toolbar to answer "why is this order's price
 * different from today's?": an order's date against the changes since.
 */
const PricingHistoryDialog = ({
  ownerId = null,
  ownerName,
  onClose,
}: PricingHistoryDialogProps) => {
  const [days, setDays] = useState<number>(30);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:items-center">
      <div className="w-full max-w-4xl rounded-xl border border-border-primary bg-fill-primary p-5 shadow-xl">
        <div className="mb-1 flex items-baseline justify-between gap-3">
          <h2 className="text-lg font-bold">
            Price history{ownerName ? ` · ${ownerName}` : ''}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-sm text-text-muted hover:text-text-primary"
          >
            Close
          </button>
        </div>
        <p className="mb-4 text-[13px] text-text-muted">
          Who changed a price or a rate, and when. Changes to an owner&apos;s
          rates move every wine they hold, so they are marked in amber.
        </p>
        <div className="mb-3 flex gap-1.5">
          {WINDOWS.map((window) => (
            <button
              key={window}
              type="button"
              onClick={() => setDays(window)}
              className={`rounded-full px-3 py-1 text-xs font-medium ${
                days === window
                  ? 'bg-text-primary text-background-primary'
                  : 'bg-fill-secondary text-text-secondary hover:bg-surface-muted'
              }`}
            >
              {window === 365 ? '1 year' : `${window} days`}
            </button>
          ))}
        </div>
        <div className="max-h-[60vh] overflow-y-auto">
          <PricingChangeList ownerId={ownerId} days={days} />
        </div>
      </div>
    </div>
  );
};

export default PricingHistoryDialog;
