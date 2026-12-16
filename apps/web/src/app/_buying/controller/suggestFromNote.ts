import { createAnthropic } from '@ai-sdk/anthropic';
import { TRPCError } from '@trpc/server';
import { generateObject } from 'ai';
import { z } from 'zod';

import { adminProcedure } from '@/lib/trpc/procedures';
import logger from '@/utils/logger';

import getDistributors from '../data/getDistributors';
import getOpenDemand from '../data/getOpenDemand';
import loadPurchases from '../data/loadPurchases';
import assertBuyingReady from '../utils/assertBuyingReady';
import wineKeyOf from '../utils/wineKeyOf';

const answerSchema = z.object({
  allocations: z.array(
    z.object({
      line: z.number().int().describe('The line number as listed'),
      bottles: z.number().int().describe('Bottles of that line'),
      purpose: z.enum(['stock', 'consign', 'replenish', 'preorder', 'private_client']),
      distributor: z.string().nullable().describe('Distributor name exactly as listed, for consign / replenish / preorder'),
      client: z.string().nullable().describe('Client name for private_client, as written in the note'),
    }),
  ),
});

/**
 * Turn Kevin's one sentence ("6 Brochet for Ahmed, Ramonet for CD
 * consignment, rest replenish CD") into a purpose for each line
 *
 * Suggestions only: nothing is saved. Each comes back linked to the open
 * order it most likely means (the client's PCO for that wine, the
 * distributor's pre-order), for a person to accept or correct.
 */
const suggestFromNote = adminProcedure
  .input(z.object({ purchaseId: z.string().uuid(), note: z.string().min(3).max(2000) }))
  .mutation(async ({ input }) => {
    await assertBuyingReady();

    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'AI is not configured.' });

    const [[purchase], distributors, demand] = await Promise.all([
      loadPurchases({ ids: [input.purchaseId] }),
      getDistributors(),
      getOpenDemand(),
    ]);
    if (!purchase) throw new TRPCError({ code: 'NOT_FOUND', message: 'No such purchase' });

    const listed = purchase.lines
      .map((line, index) => `${index + 1}. ${line.productName}${line.vintage ? ` ${line.vintage}` : ''}: ${line.bottles} bottles`)
      .join('\n');

    let answer: z.infer<typeof answerSchema>;
    try {
      const result = await generateObject({
        model: createAnthropic({ apiKey: key })('claude-sonnet-4-6'),
        schema: answerSchema,
        system:
          'You split a wine purchase into purposes from the buyer\'s note. Purposes: stock (general stock), consign (consignment to a distributor), replenish (refill a distributor), preorder (a distributor\'s pre-order), private_client (a named private client). "CD" means City Drinks, "TBS" means The Bottle Store. Give the distributor exactly as listed. "Rest" means the bottles not yet assigned. Only use what the note says; lines the note does not mention are left out. Bottles for a line never exceed that line.',
        prompt: `Distributors: ${distributors.map((d) => d.name).join(', ') || 'none'}\n\nLines:\n${listed}\n\nNote: ${input.note}`,
      });
      answer = result.object;
    } catch (error) {
      logger.error('Buying: note could not be read', { error });
      throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'The note could not be read. Set the purposes by hand.' });
    }

    const findDistributor = (name: string | null) => {
      if (!name) return null;
      const lower = name.toLowerCase();
      return distributors.find((d) => d.name.toLowerCase() === lower || d.legalName.toLowerCase() === lower) ??
        distributors.find((d) => [d.name, d.legalName].some((n) => n.toLowerCase().includes(lower) || lower.includes(n.toLowerCase()))) ?? null;
    };

    const byLine: Record<string, Array<Record<string, unknown> & { bottles: number; purpose: string }>> = {};

    for (const a of answer.allocations) {
      const line = purchase.lines[a.line - 1];
      if (!line || a.bottles <= 0) continue;
      const lineKey = wineKeyOf(line.lwin18, line.vintage);
      const used = (byLine[line.id] ?? []).reduce((s, x) => s + x.bottles, 0);
      const bottles = Math.min(a.bottles, line.bottles - used);
      if (bottles <= 0) continue;

      const distributor = findDistributor(a.distributor);
      const order =
        a.purpose === 'private_client' && a.client
          ? demand.find(
              (d) => d.purpose === 'private_client' && d.key === lineKey && d.clientName?.toLowerCase().includes(a.client!.toLowerCase().split(' ')[0] ?? ''),
            )
          : a.purpose === 'preorder'
            ? demand.find((d) => d.purpose === 'preorder' && d.key === lineKey && (!distributor || d.distributorId === distributor.id))
            : null;

      (byLine[line.id] ??= []).push({
        bottles,
        purpose: a.purpose,
        distributorId: distributor?.id ?? order?.distributorId ?? null,
        distributorName: distributor?.name ?? order?.distributorName ?? null,
        pcoItemId: order?.pcoItemId ?? null,
        pcoId: order?.pcoId ?? null,
        pcoNumber: order?.pcoNumber ?? null,
        soItemId: order?.soItemId ?? null,
        soId: order?.soId ?? null,
        soNumber: order?.soNumber ?? null,
        clientName: a.purpose === 'private_client' ? (order?.clientName ?? a.client) : null,
      });
    }

    return { byLine };
  });

export default suggestFromNote;
