import type { SalesQuote } from '@/database/schema';

type FollowUpQuote = Pick<
  SalesQuote,
  'id' | 'quoteRef' | 'client' | 'status' | 'validUntil' | 'publishedAt' | 'options'
>;

const DAY = 24 * 60 * 60 * 1000;

/** yyyy-MM-dd plus whole days */
const addDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

/**
 * The quotes that need a person to follow them up
 *
 * - **unanswered**: live for 3 days or more with no acceptance and not lost,
 *   whether the client has opened it or not (the text says which)
 * - **expiring**: live, unanswered, and its valid-until date is today or in
 *   the next 2 days
 * - **noDraft**: accepted a day or more ago and still no Zoho draft
 *
 * Pure, so the rules can be tested; the Team Tasks ops checks turn each into
 * a part.
 *
 * @param quotes - Every quote with its options
 * @param now - The moment to judge by
 * @param today - Today in the UAE, as yyyy-MM-dd
 * @returns The three lists
 */
const quoteFollowUps = (quotes: FollowUpQuote[], now: Date, today: string) => {
  const unanswered: FollowUpQuote[] = [];
  const expiring: FollowUpQuote[] = [];
  const noDraft: FollowUpQuote[] = [];
  const soon = addDays(today, 2);

  for (const quote of quotes) {
    const options = quote.options ?? {};

    if (options.acceptance) {
      if (!options.zohoDraft && now.getTime() - Date.parse(options.acceptance.acceptedAt) >= DAY) {
        noDraft.push(quote);
      }
      continue;
    }

    if (quote.status !== 'published' || options.lost) continue;

    const until = quote.validUntil ? String(quote.validUntil).slice(0, 10) : null;
    if (until && until < today) continue;

    const sentAt = options.sentAt ?? (quote.publishedAt ? new Date(quote.publishedAt).toISOString() : null);
    if (sentAt && now.getTime() - Date.parse(sentAt) >= 3 * DAY) unanswered.push(quote);
    if (until && until <= soon) expiring.push(quote);
  }

  return { unanswered, expiring, noDraft };
};

export default quoteFollowUps;
