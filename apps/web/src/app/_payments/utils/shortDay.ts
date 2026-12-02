const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * A `YYYY-MM-DD` date as "25 Nov"
 *
 * @example
 *   shortDay('2026-11-25'); // '25 Nov'
 *
 * @param iso - The date
 * @returns The short label, or an empty string for no date
 */
const shortDay = (iso: string | null | undefined) => {
  if (!iso) return '';
  const [, m = 1, d = 1] = iso.slice(0, 10).split('-').map(Number);
  return `${d} ${MONTHS[m - 1] ?? ''}`;
};

export default shortDay;
