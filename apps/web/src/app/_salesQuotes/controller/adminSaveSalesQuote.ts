import { TRPCError } from '@trpc/server';
import { and, eq, ne } from 'drizzle-orm';

import db from '@/database/client';
import { salesQuotes } from '@/database/schema';
import type { SalesQuoteLine } from '@/database/schema';
import { adminProcedure } from '@/lib/trpc/procedures';

import { SERVER_OPTION_KEYS } from '../constants';
import { saveSalesQuoteSchema } from '../schemas/salesQuoteSchemas';
import quoteTotals from '../utils/quoteTotals';
import withSlugSuffix from '../utils/withSlugSuffix';

/**
 * Create or update a sales quote.
 *
 * The slug is the public URL, so uniqueness is checked explicitly rather than
 * relying on the unique index — a caught constraint error cannot tell the user
 * which field clashed. Totals are recomputed on every save so the dashboard
 * never drifts from the lines.
 *
 * Saving never changes `status`: publishing is a separate, deliberate action.
 *
 * A new or changed slug gets a random suffix so its public link cannot be
 * guessed; an unchanged slug is kept so links already sent keep working.
 */
const adminSaveSalesQuote = adminProcedure
  .input(saveSalesQuoteSchema)
  .mutation(async ({ ctx, input }) => {
    const { id, lines, options: inputOptions, contactEmail, ...fields } = input;

    const [existing] = id
      ? await db
          .select({ slug: salesQuotes.slug, options: salesQuotes.options })
          .from(salesQuotes)
          .where(eq(salesQuotes.id, id))
          .limit(1)
      : [];

    if (id && !existing) {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'Quote not found' });
    }

    /*
      A new slug always gets the random suffix, including a slug changed on
      edit (otherwise renaming a quote made its public link guessable). An
      unchanged slug is kept exactly, so links already sent keep working.
    */
    const slug =
      existing && existing.slug === input.slug ? input.slug : withSlugSuffix(input.slug);
    const rest = { ...fields, slug };

    /*
      The builder screen has no fields for these, so saving from it used to
      wipe a lead note or payment terms set on the quote. Keep the stored
      value unless the save supplies one.
    */
    const stored = existing?.options ?? {};
    /*
      What the server recorded — the below-cost reason, when it was sent,
      viewed, accepted or lost, its Zoho draft — is never the builder's to
      change, so it survives every save.
    */
    const serverOwned = Object.fromEntries(
      SERVER_OPTION_KEYS.filter((key) => stored[key] !== undefined).map((key) => [key, stored[key]]),
    );
    const options = {
      ...(stored.leadNote !== undefined && { leadNote: stored.leadNote }),
      ...(stored.paymentTerms !== undefined && { paymentTerms: stored.paymentTerms }),
      ...(stored.extraTerms !== undefined && { extraTerms: stored.extraTerms }),
      ...inputOptions,
      ...serverOwned,
    };

    const clash = await db
      .select({ id: salesQuotes.id })
      .from(salesQuotes)
      .where(
        id
          ? and(eq(salesQuotes.slug, slug), ne(salesQuotes.id, id))
          : eq(salesQuotes.slug, slug),
      )
      .limit(1);

    if (clash.length) {
      throw new TRPCError({
        code: 'CONFLICT',
        message: `The slug "${slug}" is already used by another quote`,
      });
    }

    const totals = quoteTotals(
      lines as SalesQuoteLine[],
      options.orderUnit ?? 'bottle',
    );

    const values = {
      ...rest,
      contactEmail: contactEmail || null,
      lines: lines as SalesQuoteLine[],
      options,
      validUntil: input.validUntil || null,
      promoUntil: input.promoUntil || null,
      totalBottles: totals.bottles,
      totalUsd: totals.usd,
    };

    if (id) {
      const [updated] = await db
        .update(salesQuotes)
        .set(values)
        .where(eq(salesQuotes.id, id))
        .returning();

      if (!updated) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Quote not found' });
      }

      return updated;
    }

    const [created] = await db
      .insert(salesQuotes)
      .values({ ...values, createdBy: ctx.user.id })
      .returning();

    if (!created) {
      throw new TRPCError({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Failed to create quote',
      });
    }

    return created;
  });

export default adminSaveSalesQuote;
