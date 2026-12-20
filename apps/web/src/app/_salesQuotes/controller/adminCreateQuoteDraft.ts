import { TRPCError } from '@trpc/server';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import { createOrder } from '@/app/_lpo/controller/adminCreateZohoOrder';
import dubaiToday from '@/app/_teamTasks/utils/dubaiToday';
import { startDraftHold } from '@/app/_zohoSalesOrders/data/draftHolds';
import db from '@/database/client';
import { salesQuotes } from '@/database/schema';
import USD_TO_AED from '@/lib/currency/usdToAed';
import { adminProcedure } from '@/lib/trpc/procedures';
import { isZohoConfigured } from '@/lib/zoho/client';
import { getSalesOrder } from '@/lib/zoho/salesOrders';
import logger from '@/utils/logger';

import planOrderLines from '../utils/planOrderLines';

/** Quotes whose draft is being created right now on this server */
const inFlight = new Set<string>();

/**
 * Turn a client's acceptance into a draft sales order in Zoho, and hold its wine
 *
 * Staff press this; the public page never does. The accepted lines are
 * planned with planOrderLines (a part case becomes its own pack code, sold as
 * cases at a case rate) and created through the LPO tool's own path, so the
 * customer match, the pack codes, the duplicate check on the reference and the
 * draft status are the same as for a client LPO. The wine is then held as any
 * draft is held (startDraftHold), and the order is recorded on the quote.
 *
 * Prices are the quote's, in USD. The quote ref is the order's reference, so
 * pressing twice finds the first draft instead of raising a second.
 *
 * @example
 *   await trpcClient.salesQuotes.admin.createZohoDraft.mutate({ id, clientContactId });
 */
const adminCreateQuoteDraft = adminProcedure
  .input(
    z.object({
      id: z.string().uuid(),
      /** The Zoho customer, picked from Zoho's list; else matched by name */
      clientContactId: z.string().optional(),
    }),
  )
  .mutation(async ({ input, ctx }) => {
    if (!isZohoConfigured()) {
      throw new TRPCError({ code: 'PRECONDITION_FAILED', message: 'Zoho is not configured on this environment.' });
    }

    const [quote] = await db.select().from(salesQuotes).where(eq(salesQuotes.id, input.id)).limit(1);

    if (!quote) throw new TRPCError({ code: 'NOT_FOUND', message: 'Quote not found' });

    const acceptance = quote.options?.acceptance;
    if (!acceptance) {
      throw new TRPCError({ code: 'BAD_REQUEST', message: 'The client has not accepted this quote yet.' });
    }
    if (quote.options?.zohoDraft) {
      throw new TRPCError({
        code: 'CONFLICT',
        message: `This quote already has Zoho draft ${quote.options.zohoDraft.salesOrderNumber ?? ''}.`,
      });
    }

    const sizeOf = new Map(quote.lines.map((line) => [line.lwin18, line]));
    const planned = planOrderLines(
      acceptance.lines.map((line) => {
        const stored = sizeOf.get(line.lwin18);
        return {
          lwin18: line.lwin18,
          wine: line.wine,
          vintage: line.vintage,
          size: stored?.size ?? 75,
          pack: stored?.pack ?? 1,
          qty: line.bottles,
          busd: line.busd,
        };
      }),
    );

    const problems = planned.filter((line) => line.problem);
    if (problems.length) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: `Cannot create the draft: ${problems
          .map((line) => `${line.wine} ${line.vintage}: ${line.problem}`)
          .join('; ')}. Nothing has been created.`,
      });
    }

    if (inFlight.has(quote.id)) {
      throw new TRPCError({ code: 'CONFLICT', message: 'This draft is already being created. Wait for it to finish.' });
    }
    inFlight.add(quote.id);

    try {
      const offered = new Map(quote.lines.map((line) => [line.lwin18, line]));
      const created = await createOrder(
        {
          client: quote.clientCompany || acceptance.company || quote.client,
          clientContactId: input.clientContactId,
          poNumber: quote.quoteRef,
          poDate: dubaiToday(),
          creditTerms: null,
          billingCurrency: 'USD',
          excluded: [],
          lines: planned.map((line, i) => ({
            // the code of the stock offered; createOrder swaps in the sold pack
            lwin18: acceptance.lines[i]!.lwin18,
            wine: line.wine,
            vintage: Number(line.vintage) || null,
            bottles: line.bottles,
            soldPack: line.soldPack,
            // createOrder takes AED and bills USD at the same peg, so this round-trips exactly
            unitPriceAed: line.pricePerBottle * USD_TO_AED,
            bottleSizeMl: (offered.get(acceptance.lines[i]!.lwin18)?.size ?? 75) * 10,
          })),
        },
        {
          notes:
            `Created from accepted quotation ${quote.quoteRef} (${acceptance.acceptedBy}, ` +
            `${acceptance.acceptedAt.slice(0, 10)}). Prices In Bond USD as quoted — check before confirming.`,
        },
      );

      /*
        Held as any draft is held, so the wine cannot be sold twice while the
        client's order is confirmed. A hold that fails leaves the draft in
        place: it can be held from the order desk.
      */
      let held = false;
      if (created.salesOrderId) {
        try {
          const remote = await getSalesOrder(created.salesOrderId);
          await startDraftHold({ db, remote, userId: ctx.user.id });
          held = true;
        } catch (error) {
          logger.error('Quote draft: hold failed', { quoteId: quote.id, error: String(error) });
        }
      }

      const zohoDraft = {
        salesOrderId: created.salesOrderId,
        salesOrderNumber: created.salesOrderNumber,
        at: new Date().toISOString(),
        by: ctx.user.name ?? ctx.user.email ?? null,
        held,
      };

      await db
        .update(salesQuotes)
        .set({ options: sql`${salesQuotes.options} || ${JSON.stringify({ zohoDraft })}::jsonb` })
        .where(eq(salesQuotes.id, quote.id));

      return { ...zohoDraft, lineCount: created.lineCount, itemsCreated: created.itemsCreated };
    } finally {
      inFlight.delete(quote.id);
    }
  });

export default adminCreateQuoteDraft;
