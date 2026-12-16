import { deleteStoredFile } from '@/lib/blob/privateFiles';
import logger from '@/utils/logger';

/**
 * Delete identity document files from whichever store holds each one
 *
 * New documents live in the private store and older ones in the public store
 * (encrypted), so each file is deleted with the right token. Best effort: the
 * records are already gone by the time this runs, so a failed clean-up is
 * logged and never thrown.
 *
 * @example
 *   await deleteIdentityFiles(removed.map((row) => row.fileUrl));
 *
 * @param urls - Stored file URLs; empty values are ignored
 */
const deleteIdentityFiles = async (urls: (string | null | undefined)[]) => {
  const results = await Promise.allSettled(
    urls.filter((url): url is string => Boolean(url)).map((url) => deleteStoredFile(url)),
  );

  for (const result of results) {
    if (result.status === 'rejected') {
      logger.error('Could not delete identity document file', {
        error:
          result.reason instanceof Error ? result.reason.message : String(result.reason),
      });
    }
  }
};

export default deleteIdentityFiles;
