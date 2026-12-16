import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

import db from '@/database/client';
import { partnerIdentityDocuments } from '@/database/schema';
import { cellarHolderProcedure } from '@/lib/trpc/procedures';

import deleteIdentityFiles from '../data/deleteIdentityFiles';

/**
 * Remove an identity document a member has uploaded
 *
 * Scoped to the caller's own partner, so the worst a tampered request can do
 * is delete something the caller already owns. The stored file is deleted
 * from Blob as well (private or public store), since it stays stored until it is.
 */
const memberDeleteIdentityDocument = cellarHolderProcedure
  .input(z.object({ documentType: z.string().max(60) }))
  .mutation(async ({ ctx, input }) => {
    const removed = await db
      .delete(partnerIdentityDocuments)
      .where(
        and(
          eq(partnerIdentityDocuments.partnerId, ctx.partner.id),
          eq(partnerIdentityDocuments.documentType, input.documentType),
        ),
      )
      .returning({ fileUrl: partnerIdentityDocuments.fileUrl });

    // Best effort: the record is gone either way
    await deleteIdentityFiles(removed.map((row) => row.fileUrl));

    return { deleted: true };
  });

export default memberDeleteIdentityDocument;
