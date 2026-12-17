import { z } from 'zod';

import isVercelBlobUrl from '@/utils/isVercelBlobUrl';

/**
 * A supplier invoice as read by the document parser, checked by a person
 */
const createPurchaseSchema = z.object({
  supplierName: z.string().trim().min(1).max(200),
  invoiceNumber: z.string().trim().max(100).nullish(),
  invoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  currency: z.string().length(3).nullish(),
  invoiceTotal: z.number().finite().nullish(),
  documentUrl: z
    .string()
    .url()
    .max(2000)
    .refine((url) => isVercelBlobUrl(url), 'The invoice must be a file uploaded to C&C')
    .nullish(),
  documentName: z.string().max(300).nullish(),
  route: z.enum(['coterie', 'direct_rak']).default('direct_rak'),
  expectedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  whyNote: z.string().max(2000).nullish(),
  warnings: z.array(z.string().max(300)).max(20).default([]),
  lines: z
    .array(
      z.object({
        productName: z.string().trim().min(1).max(300),
        producer: z.string().max(200).nullish(),
        vintage: z.number().int().min(1800).max(2100).nullish(),
        lwin: z.string().max(40).nullish(),
        bottleSizeMl: z.number().int().positive().default(750),
        bottlesPerCase: z.number().int().positive().nullish(),
        bottles: z.number().int().positive(),
        unitPrice: z.number().finite().nullish(),
        lineTotal: z.number().finite().nullish(),
        sourceItem: z.record(z.string(), z.unknown()).nullish(),
      }),
    )
    .min(1, 'The invoice has no lines to buy')
    .max(400),
});

export type CreatePurchaseInput = z.infer<typeof createPurchaseSchema>;

export default createPurchaseSchema;
