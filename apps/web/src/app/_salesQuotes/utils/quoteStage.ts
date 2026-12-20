import type { SalesQuote } from '@/database/schema';

export type QuoteStage =
  | 'draft'
  | 'sent'
  | 'viewed'
  | 'accepted'
  | 'ordered'
  | 'lost'
  | 'expired'
  | 'archived';

export const STAGE_LABEL: Record<QuoteStage, string> = {
  draft: 'Draft',
  sent: 'Sent',
  viewed: 'Viewed',
  accepted: 'Accepted',
  ordered: 'Zoho draft',
  lost: 'Lost',
  expired: 'Expired',
  archived: 'Archived',
};

export const STAGE_TONE: Record<QuoteStage, 'muted' | 'info' | 'success' | 'warning' | 'danger'> = {
  draft: 'muted',
  sent: 'info',
  viewed: 'info',
  accepted: 'success',
  ordered: 'success',
  lost: 'danger',
  expired: 'warning',
  archived: 'muted',
};

type StageInput = Pick<SalesQuote, 'status' | 'validUntil' | 'options'>;

/**
 * Where a quote stands in the sales pipeline
 *
 * The outcome wins over the status: a quote with a Zoho draft is ordered and
 * one marked lost is lost, whatever happened to its link afterwards. An open
 * quote is expired once its valid-until date has passed, viewed once a client
 * has opened it, else sent.
 *
 * @example
 *   quoteStage({ status: 'published', validUntil: '2026-12-31', options: { viewCount: 2 } }, '2026-12-20');
 *   // 'viewed'
 *
 * @param quote - The quote's status, validity and options
 * @param today - Today in the UAE, as yyyy-MM-dd
 * @returns The stage
 */
const quoteStage = (quote: StageInput, today: string): QuoteStage => {
  const options = quote.options ?? {};

  if (options.zohoDraft) return 'ordered';
  if (options.acceptance) return 'accepted';
  if (options.lost) return 'lost';
  if (quote.status === 'draft') return 'draft';
  if (quote.status === 'archived') return 'archived';

  const until = quote.validUntil ? String(quote.validUntil).slice(0, 10) : null;
  if (until && until < today) return 'expired';

  return (options.viewCount ?? 0) > 0 ? 'viewed' : 'sent';
};

export default quoteStage;
