import WinelabsCapError from './WinelabsCapError';

/**
 * A Wine Labs failure as a sentence a person can act on
 *
 * Wine Labs passes its own internals through on failure (e.g. "Failed to
 * fetch exchange trades: HTTPSConnectionPool(host=...)"). Those belong in the
 * logs, not on screen; this maps them to what happened and what to do.
 *
 * @example
 *   readableWinelabsError(new Error('Wine Labs exchange/trades failed (500): HTTPSConnectionPool...'));
 *   // 'Wine Labs could not reach its exchange data. This is on their side; try again later.'
 *
 * @param error - The thrown error, or a stored error string
 * @param status - The HTTP status, when known (winelabs_calls.status)
 * @returns A short readable message
 */
const readableWinelabsError = (error: unknown, status?: number | null) => {
  if (error instanceof WinelabsCapError) return error.message;

  const raw = error instanceof Error ? error.message : String(error ?? '');

  // Already written for people
  if (/credit cap/i.test(raw)) return raw;
  if (/not configured/i.test(raw)) return 'Wine Labs is not set up on this server.';

  const code = status ?? (Number(/\((\d{3})\)/.exec(raw)?.[1]) || null);

  if (code === 401 || code === 403 || /unauthori[sz]ed|forbidden|invalid user/i.test(raw)) {
    return 'Wine Labs refused our account key. Check the Wine Labs user id setting.';
  }
  if (code === 429 || /rate limit|too many requests/i.test(raw)) {
    return 'Wine Labs is limiting requests. Try again in a few minutes.';
  }
  if (/HTTPSConnectionPool|Max retries|Failed to fetch exchange/i.test(raw)) {
    return 'Wine Labs could not reach its exchange data. This is on their side; try again later.';
  }
  if (code === 0 || /unreachable|timeout|timed out|aborted|ECONN|fetch failed|did not answer/i.test(raw)) {
    return 'Wine Labs did not answer. Try again in a few minutes.';
  }
  if (code !== null && code >= 500) {
    return 'Wine Labs had a problem on its side. Try again later.';
  }
  if (code === 400 || code === 422) {
    return 'Wine Labs did not accept the request for this wine.';
  }

  return 'Wine Labs returned an error. The details are in the logs.';
};

export default readableWinelabsError;
