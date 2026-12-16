import isVercelBlobUrl from './isVercelBlobUrl';

/**
 * Whether a file address is one of our own store's files inside a given folder
 *
 * Mutations that attach an uploaded file to a record use this to accept only
 * the file the caller's own upload produced (its folder names the caller, and
 * the record), never any address in our store. A record holding a file is
 * what lets its parties open it through /api/files, so attaching someone
 * else's file address to your own record would otherwise open it to you.
 *
 * @example
 *   isBlobUrlInFolder(url, `payment-proofs/${user.id}/`);
 *
 * @param url - The file address
 * @param folder - The folder it must sit in, with a trailing slash
 * @returns True when the address is our store's and inside the folder
 */
const isBlobUrlInFolder = (url: string, folder: string) => {
  if (!isVercelBlobUrl(url)) return false;

  try {
    const pathname = decodeURIComponent(new URL(url).pathname.replace(/^\/+/, ''));
    if (pathname.includes('..')) return false;

    return pathname.startsWith(folder);
  } catch {
    return false;
  }
};

export default isBlobUrlInFolder;
