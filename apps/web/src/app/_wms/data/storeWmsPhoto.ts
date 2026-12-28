import { TRPCError } from '@trpc/server';
import { fileTypeFromBuffer } from 'file-type';

import { putPrivateFile } from '@/lib/blob/privateFiles';

/** Image types accepted for uploaded photos. */
const ALLOWED_IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

const MAX_FILE_SIZE = 4 * 1024 * 1024; // 4MB (client compresses before upload; stays under Vercel 4.5MB body limit after base64)

/**
 * Store a warehouse photo sent from the scanner as a base64 data URL
 *
 * The receiving photo and the repack photo both come through here: the size
 * is capped, the real type is read from the file's own bytes (not the
 * client's claim), the name is sanitised, and the file goes to private blob
 * storage under `folder`.
 *
 * @example
 *   const { url } = await storeWmsPhoto({ file, filename, folder: 'wms/repacks/RPK-0001' });
 *
 * @param input.file - The photo as a data URL
 * @param input.filename - The name it was taken under
 * @param input.folder - Where it is stored, without a trailing slash
 * @returns The stored file's URL
 */
const storeWmsPhoto = async ({ file, filename, folder }: { file: string; filename: string; folder: string }) => {
  // Extract base64 data
  const base64Data = file.split(',')[1];
  if (!base64Data) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Invalid file format. Expected base64 data URL.',
    });
  }

  const buffer = Buffer.from(base64Data, 'base64');

  if (buffer.length > MAX_FILE_SIZE) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: `File size exceeds maximum of ${MAX_FILE_SIZE / 1024 / 1024}MB`,
    });
  }

  // Verify the ACTUAL file type from magic bytes (not the client's claim)
  const detected = await fileTypeFromBuffer(buffer);
  if (!detected || !ALLOWED_IMAGE_MIMES.includes(detected.mime)) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Unsupported image type' });
  }

  const sanitizedFilename = filename.replace(/[^a-zA-Z0-9.-]/g, '_');
  const blobFilename = `${folder}/${Date.now()}-${sanitizedFilename}`;

  // Upload to Vercel Blob (using the verified content type)
  const blob = await putPrivateFile(blobFilename, buffer, detected.mime);

  return { url: blob.url };
};

export default storeWmsPhoto;
