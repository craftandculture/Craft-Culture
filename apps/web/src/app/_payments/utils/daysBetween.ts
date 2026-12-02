/**
 * Whole days from one `YYYY-MM-DD` date to another
 *
 * @example
 *   daysBetween('2026-11-12', '2026-12-01'); // 19
 *
 * @param from - The earlier date
 * @param to - The later date
 * @returns The difference in days (negative when `to` is earlier)
 */
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export default daysBetween;
