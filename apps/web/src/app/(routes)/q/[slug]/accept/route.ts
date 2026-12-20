import { eq, sql } from 'drizzle-orm';

import notifyQuoteAccepted from '@/app/_salesQuotes/data/notifyQuoteAccepted';
import buildAcceptance, {
  acceptQuoteSchema,
  acceptRefusal,
} from '@/app/_salesQuotes/utils/buildAcceptance';
import memoryRateLimit from '@/app/_salesQuotes/utils/memoryRateLimit';
import dubaiToday from '@/app/_teamTasks/utils/dubaiToday';
import db from '@/database/client';
import { salesQuotes } from '@/database/schema';
import logger from '@/utils/logger';
import tryCatch from '@/utils/tryCatch';

/** A client may send a fresh acceptance for the same quote at most this often */
const QUOTE_COOLDOWN_MS = 60_000;

const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'private, no-store',
      'x-robots-tag': 'noindex, nofollow',
    },
  });

/**
 * A client accepts a published quote: POST /q/<slug>/accept
 *
 * Public, like the quote page itself. The acceptance is checked against the
 * quote (lines, quantities, prices from the quote, never from the request),
 * recorded on the quote and posted to #tasks. Nothing is created in Zoho from
 * here: staff check it and press "Create Zoho draft" in the Quote Builder.
 *
 * Refused for a quote that is not published, has expired, was marked lost or
 * already has its draft. Limited per IP (in memory) and per quote (a cooldown
 * kept on the quote, which every server instance sees).
 */
export const POST = async (
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) => {
  const { slug } = await params;
  const ip =
    request.headers.get('x-real-ip') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown';

  if (!memoryRateLimit(`quote-accept:${ip}`, 5, 10 * 60_000)) {
    return reply(429, { error: 'Too many attempts. Please wait a few minutes and try again.' });
  }

  const text = await request.text();
  if (text.length > 50_000) return reply(413, { error: 'This order is too large to send.' });

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return reply(400, { error: 'The order could not be read.' });
  }

  const parsed = acceptQuoteSchema.safeParse(json);
  if (!parsed.success) {
    return reply(400, { error: 'Please give your name and company, and choose at least one wine.' });
  }

  const [rows, loadError] = await tryCatch(
    db.select().from(salesQuotes).where(eq(salesQuotes.slug, slug)).limit(1),
  );

  if (loadError) {
    logger.error('Quote accept: could not load the quote', { slug, error: loadError });
    return reply(500, { error: 'Something went wrong. Please contact your Craft & Culture representative.' });
  }

  const quote = rows?.[0];
  if (!quote) return reply(404, { error: 'Quotation not found.' });

  const refusal = acceptRefusal(quote, dubaiToday());
  if (refusal) return reply(409, { error: refusal });

  const previous = quote.options?.acceptance?.acceptedAt;
  if (previous && Date.now() - Date.parse(previous) < QUOTE_COOLDOWN_MS) {
    return reply(429, { error: 'We have just received an acceptance for this quotation. Please wait a minute before sending a change.' });
  }

  const result = buildAcceptance(quote, parsed.data, new Date());
  if (!result.ok) return reply(400, { error: result.error });

  const [, saveError] = await tryCatch(
    db
      .update(salesQuotes)
      // merged in SQL, so a save or a view landing at the same moment is kept
      .set({
        options: sql`${salesQuotes.options} || ${JSON.stringify({ acceptance: result.acceptance })}::jsonb`,
      })
      .where(eq(salesQuotes.id, quote.id)),
  );

  if (saveError) {
    logger.error('Quote accept: could not save the acceptance', { slug, error: saveError });
    return reply(500, { error: 'Something went wrong. Please contact your Craft & Culture representative.' });
  }

  await tryCatch(notifyQuoteAccepted(quote, result.acceptance));

  return reply(200, {
    ok: true,
    message:
      'Thank you. We have your acceptance and will confirm the order and send the sales order shortly.',
  });
};
