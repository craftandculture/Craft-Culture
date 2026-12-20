import type { SalesQuote } from '@/database/schema';

type SummaryInput = Pick<SalesQuote, 'totalUsd' | 'options'> & {
  /** a Date from the database, a string once it has crossed to the browser */
  publishedAt: Date | string | null;
};

/**
 * Published → accepted over the last `days`, for the quotes list
 *
 * Counted by when the quote was first sent (sentAt, else publishedAt), so a
 * quote sent in the window and accepted after it still counts as converted.
 * Value accepted is what clients accepted, not what was offered.
 *
 * @example
 *   pipelineSummary(quotes, new Date(), 30);
 *   // { sent: 12, accepted: 3, lost: 2, rate: 0.25, sentUsd: 84000, acceptedUsd: 21000 }
 *
 * @param quotes - Every quote, with its options
 * @param now - The moment to count back from
 * @param days - The window in days
 * @returns Counts, the conversion rate (null with nothing sent) and values
 */
const pipelineSummary = (quotes: SummaryInput[], now: Date, days: number) => {
  const since = now.getTime() - days * 24 * 60 * 60 * 1000;
  let sent = 0;
  let accepted = 0;
  let lost = 0;
  let sentUsd = 0;
  let acceptedUsd = 0;

  for (const quote of quotes) {
    const options = quote.options ?? {};
    const sentAt = options.sentAt ?? (quote.publishedAt ? new Date(quote.publishedAt).toISOString() : null);
    if (!sentAt || Date.parse(sentAt) < since) continue;

    sent += 1;
    sentUsd += quote.totalUsd || 0;
    if (options.acceptance) {
      accepted += 1;
      acceptedUsd += options.acceptance.totalUsd || 0;
    } else if (options.lost) {
      lost += 1;
    }
  }

  return {
    sent,
    accepted,
    lost,
    rate: sent ? accepted / sent : null,
    sentUsd: Math.round(sentUsd),
    acceptedUsd: Math.round(acceptedUsd),
  };
};

export default pipelineSummary;
