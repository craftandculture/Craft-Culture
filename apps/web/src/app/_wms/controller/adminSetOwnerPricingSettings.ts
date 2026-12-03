import { eq } from 'drizzle-orm';

import db from '@/database/client';
import { wmsOwnerPricingSettings } from '@/database/schema';
import { adminProcedure } from '@/lib/trpc/procedures';

import { setOwnerPricingSettingsSchema } from '../schemas/pricingManagerSchema';
import recordPricingChanges from '../utils/recordPricingChanges';


/**
 * Upsert an owner's pricing settings — logistics $/btl, in-bond margin % and
 * PC margin %. These drive that owner's landed cost and selling tiers in the
 * Pricing Manager (e.g. Crurated at low logistics + 3% margins, Cru higher).
 *
 * @param ownerId - The partner/owner UUID
 * @param logisticsPerBottle - Flat logistics cost per bottle
 * @param inbondMarginPct - In-bond (B2B) margin percentage on landed cost
 * @param pcMarginPct - Private-client margin percentage on landed cost (optional)
 */
const adminSetOwnerPricingSettings = adminProcedure
  .input(setOwnerPricingSettingsSchema)
  .mutation(async ({ input, ctx }) => {
    const { ownerId, logisticsPerBottle, inbondMarginPct, pcMarginPct } = input;

    // The rates before, so the history can say what each one moved from
    const [before] = await db
      .select()
      .from(wmsOwnerPricingSettings)
      .where(eq(wmsOwnerPricingSettings.ownerId, ownerId))
      .limit(1);

    await db
      .insert(wmsOwnerPricingSettings)
      .values({
        ownerId,
        logisticsPerBottle,
        inbondMarginPct,
        pcMarginPct: pcMarginPct ?? null,
        updatedBy: ctx.user.id,
      })
      .onConflictDoUpdate({
        target: wmsOwnerPricingSettings.ownerId,
        set: {
          logisticsPerBottle,
          inbondMarginPct,
          pcMarginPct: pcMarginPct ?? null,
          updatedBy: ctx.user.id,
          updatedAt: new Date(),
        },
      });

    // These rates reach every wine the owner holds, so each move is recorded
    await recordPricingChanges(
      (
        [
          ['logisticsPerBottle', before?.logisticsPerBottle ?? null, logisticsPerBottle],
          ['inbondMarginPct', before?.inbondMarginPct ?? null, inbondMarginPct],
          ['pcMarginPct', before?.pcMarginPct ?? null, pcMarginPct ?? null],
        ] as const
      ).map(([field, oldValue, newValue]) => ({
        scope: 'owner_rates',
        ownerId,
        field,
        oldValue,
        newValue,
        changedBy: ctx.user.id,
      })),
    );

    return { ownerId, logisticsPerBottle, inbondMarginPct, pcMarginPct: pcMarginPct ?? null };
  });

export default adminSetOwnerPricingSettings;
