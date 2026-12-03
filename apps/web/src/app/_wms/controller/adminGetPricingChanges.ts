import { and, desc, eq, gte, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';

import db, { client } from '@/database/client';
import { partners, users, wmsPricingChanges } from '@/database/schema';
import { adminProcedure } from '@/lib/trpc/procedures';
import logger from '@/utils/logger';

import pakKeyOf from '../utils/pakKeyOf';

/** Scopes that reach every wine an owner holds, rather than one wine */
const RATE_SCOPES = ['owner_rates', 'bands', 'bulk'];

/**
 * The pricing history: who changed a price or a rate, when, from what, to what
 *
 * For one wine: its own changes (any owner's) plus the rate changes that
 * reach it, i.e. its owner's rates, the shared tiers and bulk runs. Without a
 * wine: everything in the window, narrowed to one owner if asked.
 *
 * Safe before the table exists: reports `available: false` rather than
 * failing, so the Pricing Manager never depends on the history being there.
 *
 * @example
 *   await trpcClient.wms.admin.stock.pricing.getChanges.query({ lwin18, ownerId });
 */
const adminGetPricingChanges = adminProcedure
  .input(
    z.object({
      lwin18: z.string().min(1).optional(),
      ownerId: z.string().uuid().nullish(),
      days: z.number().int().min(1).max(730).default(90),
      limit: z.number().int().min(1).max(500).default(200),
    }),
  )
  .query(async ({ input }) => {
    const [present] = await client<{ present: boolean }[]>`
      SELECT to_regclass('public.wms_pricing_changes') IS NOT NULL AS present
    `;

    if (!present?.present) return { available: false, changes: [] };

    const since = new Date(Date.now() - input.days * 24 * 60 * 60 * 1000);
    const ownerId = input.ownerId ?? null;

    const reachesOwner = ownerId
      ? or(eq(wmsPricingChanges.ownerId, ownerId), isNull(wmsPricingChanges.ownerId))
      : undefined;

    const scopeFilter = input.lwin18
      ? or(
          eq(wmsPricingChanges.pakKey, pakKeyOf(input.lwin18)),
          and(inArray(wmsPricingChanges.scope, RATE_SCOPES), reachesOwner),
        )
      : ownerId
        ? eq(wmsPricingChanges.ownerId, ownerId)
        : undefined;

    try {
      const changes = await db
        .select({
          id: wmsPricingChanges.id,
          at: wmsPricingChanges.createdAt,
          scope: wmsPricingChanges.scope,
          field: wmsPricingChanges.field,
          oldValue: wmsPricingChanges.oldValue,
          newValue: wmsPricingChanges.newValue,
          note: wmsPricingChanges.note,
          lwin18: wmsPricingChanges.lwin18,
          productName: wmsPricingChanges.productName,
          ownerName: partners.businessName,
          changedBy: sql<
            string | null
          >`COALESCE(${users.name}, ${users.email})`,
        })
        .from(wmsPricingChanges)
        .leftJoin(users, eq(users.id, wmsPricingChanges.changedBy))
        .leftJoin(partners, eq(partners.id, wmsPricingChanges.ownerId))
        .where(and(gte(wmsPricingChanges.createdAt, since), scopeFilter))
        .orderBy(desc(wmsPricingChanges.createdAt))
        .limit(input.limit);

      return { available: true, changes };
    } catch (error) {
      logger.error('Pricing history could not be read', { error });
      return { available: false, changes: [] };
    }
  });

export default adminGetPricingChanges;
