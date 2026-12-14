import { z } from 'zod';

/**
 * One reason some of a line's bottles were bought, as staff set it
 */
const allocationSchema = z.object({
  bottles: z.number().int().positive(),
  purpose: z.enum(['stock', 'consign', 'replenish', 'preorder', 'private_client']),
  distributorId: z.string().uuid().nullish(),
  distributorName: z.string().max(200).nullish(),
  pcoItemId: z.string().uuid().nullish(),
  pcoId: z.string().uuid().nullish(),
  pcoNumber: z.string().max(60).nullish(),
  soItemId: z.string().uuid().nullish(),
  soId: z.string().uuid().nullish(),
  soNumber: z.string().max(60).nullish(),
  clientName: z.string().max(200).nullish(),
  orderRef: z.string().max(100).nullish(),
  note: z.string().max(300).nullish(),
});

export type AllocationInput = z.infer<typeof allocationSchema>;

export default allocationSchema;
