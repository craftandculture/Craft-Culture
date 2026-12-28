import { TRPCError } from '@trpc/server';
import { z } from 'zod';

import { client } from '@/database/client';
import { wmsOperatorProcedure } from '@/lib/trpc/procedures';

import storeWmsPhoto from '../data/storeWmsPhoto';

/**
 * Add a photo to a finished repack
 *
 * The optional last step of the repack screen: the repack is already saved,
 * so a photo that fails to upload loses nothing. Stored the way receiving
 * photos are, and added to `wms_repacks.photos`. Refused before uploading if
 * that column is not there yet (a migration that did not run).
 *
 * @example
 *   await trpcClient.wms.admin.operations.addRepackPhoto.mutate({
 *     repackNumber: 'RPK-0042',
 *     file: 'data:image/jpeg;base64,...',
 *     filename: 'repack.jpg',
 *     fileType: 'image/jpeg',
 *   });
 */
const adminAddRepackPhoto = wmsOperatorProcedure
  .input(
    z.object({
      repackNumber: z.string().min(1),
      file: z.string().min(1, 'File is required'),
      filename: z.string().min(1, 'Filename is required'),
      fileType: z.enum(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']),
    }),
  )
  .mutation(async ({ input }) => {
    const [column] = await client<{ present: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'wms_repacks' AND column_name = 'photos'
      ) AS present
    `;
    if (!column?.present) {
      throw new TRPCError({ code: 'PRECONDITION_FAILED', message: 'Repack photos are not set up yet' });
    }

    const [repack] = await client<{ id: string }[]>`
      SELECT id FROM wms_repacks WHERE repack_number = ${input.repackNumber}
    `;
    if (!repack) throw new TRPCError({ code: 'NOT_FOUND', message: 'Repack not found' });

    const { url } = await storeWmsPhoto({
      file: input.file,
      filename: input.filename,
      folder: `wms/repacks/${input.repackNumber.replace(/[^a-zA-Z0-9-]/g, '_')}`,
    });

    const [saved] = await client<{ photos: string[] }[]>`
      UPDATE wms_repacks
         SET photos = CASE WHEN jsonb_typeof(photos) = 'array' THEN photos ELSE '[]'::jsonb END
                      || jsonb_build_array(${url}::text),
             updated_at = NOW()
       WHERE id = ${repack.id}
       RETURNING photos
    `;

    return { url, photos: saved?.photos ?? [url] };
  });

export default adminAddRepackPhoto;
