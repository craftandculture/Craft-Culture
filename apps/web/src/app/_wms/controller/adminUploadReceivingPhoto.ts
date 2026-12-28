import { z } from 'zod';

import { wmsOperatorProcedure } from '@/lib/trpc/procedures';

import storeWmsPhoto from '../data/storeWmsPhoto';

const uploadReceivingPhotoSchema = z.object({
  shipmentId: z.string().uuid(),
  itemId: z.string(),
  file: z.string().min(1, 'File is required'),
  filename: z.string().min(1, 'Filename is required'),
  fileType: z.enum(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']),
});

/**
 * Upload a photo during receiving
 *
 * Allows warehouse staff to capture photos of cases during receiving,
 * useful for documenting case condition, label verification, or damage.
 *
 * @example
 *   await trpcClient.wms.admin.receiving.uploadPhoto.mutate({
 *     shipmentId: 'uuid',
 *     itemId: 'item-uuid',
 *     file: 'data:image/jpeg;base64,...',
 *     filename: 'case-photo.jpg',
 *     fileType: 'image/jpeg',
 *   });
 */
const adminUploadReceivingPhoto = wmsOperatorProcedure
  .input(uploadReceivingPhotoSchema)
  .mutation(async ({ input }) => {
    const { shipmentId, itemId, file, filename } = input;

    const { url } = await storeWmsPhoto({
      file,
      filename,
      folder: `wms/receiving/${shipmentId}/${itemId}`,
    });

    return {
      url,
      shipmentId,
      itemId,
      uploadedAt: new Date().toISOString(),
    };
  });

export default adminUploadReceivingPhoto;
