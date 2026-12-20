import { eq, sql } from 'drizzle-orm';

import getCurrentUser from '@/app/_auth/data/getCurrentUser';
import renderQuote from '@/app/_salesQuotes/template/renderQuote';
import { acceptRefusal } from '@/app/_salesQuotes/utils/buildAcceptance';
import formatQuoteDate from '@/app/_salesQuotes/utils/formatQuoteDate';
import isTeamMember from '@/app/_teamTasks/utils/isTeamMember';
import db from '@/database/client';
import { salesQuotes } from '@/database/schema';
import tryCatch from '@/utils/tryCatch';

/** Link-preview fetchers and crawlers, which are not a client reading the quote */
const LINK_PREVIEW =
  /bot|crawl|spider|preview|facebookexternalhit|whatsapp|slack|telegram|discord|skype|linkedin|embedly|curl|wget|python-requests|headless/i;

/**
 * Public, unauthenticated client-facing quote page: /q/<slug>
 *
 * Served as a route handler rather than a page because the standard template is
 * a complete HTML document — a page would nest it inside the app's layouts.
 *
 * Only `published` quotes are public. A draft or archived quote still renders,
 * but only for a signed-in admin, so the team can proof a quote before the link
 * goes out without exposing it to anyone who guesses the slug.
 *
 * Nothing here is gated by middleware, which only guards /platform and
 * /welcome — that is what makes the link shareable with a client who has no
 * login.
 */
export const GET = async (
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) => {
  const { slug } = await params;

  const [rows, error] = await tryCatch(
    db
      .select()
      .from(salesQuotes)
      .where(eq(salesQuotes.slug, slug))
      .limit(1),
  );

  if (error) {
    console.error('Error loading sales quote', { error, slug });
    return new Response('Unable to load this quotation.', { status: 500 });
  }

  const quote = rows?.[0];
  const notFound = () =>
    new Response('Quotation not found.', {
      status: 404,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });

  if (!quote) return notFound();

  const isPublished = quote.status === 'published';

  // Today in the UAE, as yyyy-MM-dd, to compare with the date-only validUntil
  const todayUae = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dubai',
  }).format(new Date());
  const validUntil = quote.validUntil ? String(quote.validUntil).slice(0, 10) : null;
  const isExpired = validUntil !== null && validUntil < todayUae;

  // read on every open now, so a proof by the team is not counted as a client view
  const [user] = await tryCatch(getCurrentUser());
  const isStaff = user?.role === 'admin' && isTeamMember(user);

  // deliberately a 404 rather than a 403: an unpublished slug should look
  // like it does not exist
  if (!isPublished && !isStaff) return notFound();

  // An expired offer is no longer open to the client; staff can still proof it
  if (isExpired && !isStaff) {
    return new Response(
      `This quotation expired on ${formatQuoteDate(validUntil)}. ` +
        'Please contact your Craft & Culture representative for an updated offer.',
      {
        status: 410,
        headers: {
          'content-type': 'text/plain; charset=utf-8',
          'cache-control': 'private, no-store',
          'x-robots-tag': 'noindex, nofollow',
        },
      },
    );
  }

  /*
    A client opening a live quote: counted for the pipeline (viewed, how
    often, first and last). Staff and link-preview bots are left out — a
    WhatsApp or Slack unfurl fetches the page the moment the link is pasted.
    Merged in SQL so two opens at once both count; a failure never stops
    the page.
  */
  const agent = request.headers.get('user-agent') ?? '';
  if (isPublished && !isExpired && !isStaff && !LINK_PREVIEW.test(agent)) {
    const now = new Date().toISOString();
    const [, viewError] = await tryCatch(
      db
        .update(salesQuotes)
        .set({
          options: sql`${salesQuotes.options} || jsonb_build_object(
            'viewCount', COALESCE((${salesQuotes.options}->>'viewCount')::int, 0) + 1,
            'viewedAt', ${now}::text,
            'firstViewedAt', COALESCE(${salesQuotes.options}->>'firstViewedAt', ${now}::text)
          )`,
        })
        .where(eq(salesQuotes.id, quote.id)),
    );
    if (viewError) console.error('Could not record a quote view', { slug, error: viewError });
  }

  const html = renderQuote({
    slug: quote.slug,
    quoteRef: quote.quoteRef,
    client: quote.client,
    eyebrow: quote.eyebrow,
    h1: quote.h1,
    subtitle: quote.subtitle,
    lines: quote.lines,
    options: quote.options,
    validUntil: quote.validUntil,
    promoUntil: quote.promoUntil,
    // only a live offer can be accepted; a proof or a closed one renders as before
    acceptUrl: acceptRefusal(quote, todayUae) ? null : `/q/${encodeURIComponent(quote.slug)}/accept`,
  });

  return new Response(html, {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      // Never cached at the edge: a quote that is unpublished, edited or past
      // its validity date must stop showing immediately, and a shared cache
      // kept serving the old prices for up to six minutes
      'cache-control': 'private, no-store',
      // the template already carries a noindex meta tag; belt and braces
      'x-robots-tag': 'noindex, nofollow',
    },
  });
};
