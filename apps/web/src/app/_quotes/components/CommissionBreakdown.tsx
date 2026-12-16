'use client';

import { IconChevronDown, IconCoins } from '@tabler/icons-react';
import { useState } from 'react';

import Typography from '@/app/_ui/components/Typography/Typography';
import formatPrice from '@/utils/formatPrice';

import CommissionInfoTooltip from './CommissionInfoTooltip';

interface CommissionLineItem {
  productName: string;
  quantity: number;
  commissionPerCase: number;
  lineCommission: number;
}

export interface CommissionBreakdownProps {
  lineItems: CommissionLineItem[];
  totalCommission: number;
  currency: 'USD' | 'AED';
}

/**
 * Collapsible accordion showing sales commission breakdown
 * Commission is extracted from the total, not added on top
 *
 * @example
 *   <CommissionBreakdown
 *     lineItems={[{ productName: 'Wine', quantity: 1, commissionPerCase: 84.15, lineCommission: 84.15 }]}
 *     totalCommission={84.15}
 *     currency="USD"
 *   />
 */
const CommissionBreakdown = ({
  lineItems,
  totalCommission,
  currency,
}: CommissionBreakdownProps) => {
  const [isExpanded, setIsExpanded] = useState(false);

  return (
    <div className="overflow-hidden rounded-xl border border-border-muted bg-surface-muted">
      {/* Accordion Header */}
      <button
        type="button"
        onClick={() => setIsExpanded(!isExpanded)}
        className="flex w-full items-center justify-between px-4 py-3 transition-colors hover:bg-fill-muted sm:px-5 sm:py-4"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-fill-muted">
            <IconCoins className="h-5 w-5 text-text-muted" />
          </div>
          <div className="flex flex-col items-start gap-0.5">
            <div className="flex items-center gap-1.5">
              <Typography
                variant="bodySm"
                className="font-semibold text-text-primary sm:text-base"
              >
                Your Earnings
              </Typography>
              <CommissionInfoTooltip />
            </div>
            <Typography
              variant="bodyXs"
              className="text-[10px] text-text-muted sm:text-xs"
            >
              Tap to see breakdown
            </Typography>
          </div>
        </div>
        <div className="flex items-center gap-2 sm:gap-3">
          <Typography
            variant="bodySm"
            className="text-lg font-bold text-text-primary sm:text-xl"
          >
            {formatPrice(totalCommission, currency)}
          </Typography>
          <IconChevronDown
            className={`h-4 w-4 text-text-muted transition-transform sm:h-5 sm:w-5 ${
              isExpanded ? 'rotate-180' : ''
            }`}
          />
        </div>
      </button>

      {/* Accordion Content - Per-line breakdown */}
      {isExpanded && (
        <div className="border-t border-border-muted bg-surface-primary px-3 py-3 sm:px-4 sm:py-3">
          {/* Product breakdown - scrollable for many items */}
          <div className="max-h-[280px] space-y-1 overflow-y-auto pr-1">
            {lineItems.map((item, index) => (
              <div
                key={index}
                className="flex items-center justify-between gap-2 py-1 border-b border-border-muted last:border-b-0"
              >
                <div className="min-w-0 flex-1 flex items-baseline gap-2">
                  <Typography
                    variant="bodyXs"
                    className="truncate text-[11px] text-text-primary"
                  >
                    {item.productName}
                  </Typography>
                  <Typography
                    variant="bodyXs"
                    className="shrink-0 text-[10px] text-text-muted"
                  >
                    {item.quantity}× {formatPrice(item.commissionPerCase, currency)}
                  </Typography>
                </div>
                <Typography
                  variant="bodyXs"
                  className="shrink-0 tabular-nums text-[11px] font-semibold text-text-primary"
                >
                  {formatPrice(item.lineCommission, currency)}
                </Typography>
              </div>
            ))}
          </div>

          {/* Total */}
          <div className="mt-2 flex items-center justify-between border-t border-border-muted pt-2">
            <Typography
              variant="bodyXs"
              className="font-medium text-text-primary"
            >
              Total Earnings
            </Typography>
            <Typography
              variant="bodySm"
              className="tabular-nums font-bold text-text-primary"
            >
              {formatPrice(totalCommission, currency)}
            </Typography>
          </div>
        </div>
      )}
    </div>
  );
};

export default CommissionBreakdown;
