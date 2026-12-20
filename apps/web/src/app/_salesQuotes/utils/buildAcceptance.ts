import { z } from 'zod';

import type {
  SalesQuote,
  SalesQuoteAcceptance,
  SalesQuoteLine,
} from '@/database/schema';

import prepareQuoteLine from './prepareQuoteLine';
import { unitPriceUsd } from './quoteTotals';

/** What the client page posts when the client accepts */
export const acceptQuoteSchema = z.object({
  name: z.string().trim().min(2).max(120),
  company: z.string().trim().min(2).max(160),
  email: z.string().trim().email().max(200).optional().or(z.literal('')),
  note: z.string().trim().max(1000).optional(),
  /** Left empty by people; a bot that fills every field is refused */
  website: z.string().max(0).optional().or(z.literal('')),
  lines: z
    .array(
      z.object({
        /** The line's position in the quote as stored */
        idx: z.number().int().min(0),
        /** Units as the page counts them: bottles, or cases on a case quote */
        units: z.number().int().positive(),
      }),
    )
    .min(1)
    .max(300),
});

export type AcceptQuoteInput = z.infer<typeof acceptQuoteSchema>;

type AcceptableQuote = Pick<SalesQuote, 'status' | 'validUntil' | 'lines' | 'options'>;

/**
 * Why a quote cannot be accepted right now; null when it can
 *
 * @param quote - The stored quote
 * @param today - Today in the UAE, as yyyy-MM-dd
 * @returns The reason in the client's terms, or null
 */
export const acceptRefusal = (quote: AcceptableQuote, today: string) => {
  if (quote.status !== 'published') return 'This quotation is no longer open.';

  const until = quote.validUntil ? String(quote.validUntil).slice(0, 10) : null;
  if (until && until < today) return 'This quotation has expired.';

  const options = quote.options ?? {};
  if (options.lost) return 'This quotation is no longer open.';
  if (options.zohoDraft) {
    return 'Your acceptance is already being processed. Please contact your Craft & Culture representative to change it.';
  }

  return null;
};

/**
 * Check a client's acceptance against the quote and turn it into the record
 * kept on the quote
 *
 * Each line must be one the quote offers, not sold out, and within what the
 * page lets the client choose; quantities are converted to bottles so staff
 * and the Zoho draft work in one unit. Prices are taken from the quote, never
 * from the request.
 *
 * @example
 *   buildAcceptance(quote, input, new Date());
 *   // { ok: true, acceptance: { acceptedBy: 'Sam Lee, TBS', lines: [...], totalUsd: 4200 } }
 *
 * @param quote - The stored quote
 * @param input - The parsed request
 * @param now - When it was submitted
 * @returns The acceptance, or the reason it was refused
 */
const buildAcceptance = (
  quote: Pick<SalesQuote, 'lines' | 'options'>,
  input: AcceptQuoteInput,
  now: Date,
): { ok: true; acceptance: SalesQuoteAcceptance } | { ok: false; error: string } => {
  const orderUnit = quote.options?.orderUnit === 'case' ? 'case' : 'bottle';
  const stored: SalesQuoteLine[] = quote.lines ?? [];
  const seen = new Set<number>();
  const lines: SalesQuoteAcceptance['lines'] = [];
  let totalUsd = 0;

  for (const chosen of input.lines) {
    const line = stored[chosen.idx];
    if (!line || seen.has(chosen.idx)) return { ok: false, error: 'A line on this order is not on the quotation.' };
    seen.add(chosen.idx);

    const prepared = prepareQuoteLine(line, orderUnit);
    const name = `${line.wine}${line.vintage ? ` ${line.vintage}` : ''}`;

    if (prepared.oos) return { ok: false, error: `${name} is sold out.` };
    if (!(Number(line.busd) > 0)) return { ok: false, error: `${name} has no price on this quotation.` };

    const max = prepared.maxUnits || prepared.qty;
    const bottles = prepared.unit === 'case' ? chosen.units * prepared.pack : chosen.units;

    if (chosen.units > max || bottles > prepared.avail) {
      return { ok: false, error: `${name}: no more than ${max} ${prepared.unit}${max === 1 ? '' : 's'} can be ordered.` };
    }

    const value = chosen.units * unitPriceUsd(line, orderUnit);
    totalUsd += value;
    lines.push({
      lwin18: line.lwin18,
      wine: line.wine,
      vintage: line.vintage,
      bottles,
      units: chosen.units,
      busd: Number(line.busd),
    });
  }

  return {
    ok: true,
    acceptance: {
      acceptedAt: now.toISOString(),
      acceptedBy: `${input.name}, ${input.company}`,
      name: input.name,
      company: input.company,
      ...(input.email ? { email: input.email } : {}),
      ...(input.note ? { note: input.note } : {}),
      lines,
      totalUsd: Math.round(totalUsd * 100) / 100,
    },
  };
};

export default buildAcceptance;
