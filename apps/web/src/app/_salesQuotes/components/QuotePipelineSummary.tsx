'use client';

import Typography from '@/app/_ui/components/Typography/Typography';

import type { SalesQuoteRow } from './SalesQuotesList';
import pipelineSummary from '../utils/pipelineSummary';

export interface QuotePipelineSummaryProps {
  quotes: SalesQuoteRow[];
  /** Accepted quotes still waiting on their Zoho draft */
  awaitingDraft: number;
}

const usd = (value: number) => `$${value.toLocaleString()}`;

/**
 * Conversion over the last 30 and 90 days, and what is waiting on the team
 *
 * Kept to one quiet strip above the list: the number that needs someone
 * (accepted, no draft yet) first, then sent → accepted and the value accepted.
 */
const QuotePipelineSummary = ({ quotes, awaitingDraft }: QuotePipelineSummaryProps) => {
  const now = new Date();
  const windows = [30, 90].map((days) => ({ days, ...pipelineSummary(quotes, now, days) }));

  return (
    <div className="grid gap-2 sm:grid-cols-3">
      <div className="rounded-lg border border-border-muted px-3 py-2">
        <Typography variant="bodyXs" colorRole="muted" asChild>
          <p>Accepted, no Zoho draft yet</p>
        </Typography>
        <Typography variant="bodySm" asChild>
          <p className={`tabular-nums font-semibold ${awaitingDraft ? 'text-text-danger' : ''}`}>{awaitingDraft}</p>
        </Typography>
      </div>
      {windows.map((w) => (
        <div key={w.days} className="rounded-lg border border-border-muted px-3 py-2">
          <Typography variant="bodyXs" colorRole="muted" asChild>
            <p>Last {w.days} days</p>
          </Typography>
          <Typography variant="bodySm" asChild>
            <p className="tabular-nums">
              <span className="font-semibold">
                {w.accepted} of {w.sent}
              </span>{' '}
              accepted
              {w.rate != null ? ` (${Math.round(w.rate * 100)}%)` : ''}
            </p>
          </Typography>
          <Typography variant="bodyXs" colorRole="muted" asChild>
            <p className="tabular-nums">
              {usd(w.acceptedUsd)} accepted of {usd(w.sentUsd)} sent
              {w.lost ? ` · ${w.lost} lost` : ''}
            </p>
          </Typography>
        </div>
      ))}
    </div>
  );
};

export default QuotePipelineSummary;
