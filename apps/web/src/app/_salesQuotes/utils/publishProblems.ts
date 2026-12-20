import type { SalesQuoteLine } from '@/database/schema';

/** What a quote must have before its link can go to a client */
export interface PublishCheckInput {
  lines: Pick<SalesQuoteLine, 'wine' | 'vintage' | 'busd' | 'oos'>[];
  /** date-only, e.g. "2026-08-26" */
  validUntil: string | null;
  /** Today in the UAE, as yyyy-MM-dd */
  today: string;
}

const lineName = (line: { wine: string; vintage: string }) =>
  `${line.wine}${line.vintage ? ` ${line.vintage}` : ''}`;

/**
 * The reasons a quote cannot be published, in plain words; empty when it can
 *
 * - every line on offer has a price above zero: an unpriced line read as $0 on
 *   the client page, which is an offer to give the wine away
 * - a valid-until date is set and has not passed, so the offer cannot stay
 *   open for ever
 *
 * A sold-out line carries no price on the page, so it needs none.
 *
 * @example
 *   publishProblems({ lines, validUntil: null, today: '2026-12-20' });
 *   // ['Set a valid-until date before publishing.']
 *
 * @param input - The quote's lines, its validity date and today's date
 * @returns The problems, one sentence each
 */
const publishProblems = ({ lines, validUntil, today }: PublishCheckInput) => {
  const problems: string[] = [];

  const unpriced = lines.filter((line) => !line.oos && !(Number(line.busd) > 0));
  if (unpriced.length) {
    const names = unpriced.slice(0, 5).map(lineName).join('; ');
    const more = unpriced.length > 5 ? ` and ${unpriced.length - 5} more` : '';
    problems.push(
      `${unpriced.length === 1 ? 'This line has' : 'These lines have'} no price: ${names}${more}. ` +
        'Price them, mark them sold out, or remove them.',
    );
  }

  const until = validUntil ? String(validUntil).slice(0, 10) : null;
  if (!until) {
    problems.push('Set a valid-until date before publishing.');
  } else if (until < today) {
    problems.push(`The valid-until date (${until}) has passed. Set a new one.`);
  }

  return problems;
};

export default publishProblems;
