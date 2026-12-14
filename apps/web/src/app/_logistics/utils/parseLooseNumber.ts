/**
 * Read a number written the way an invoice prints it
 *
 * European invoices write 1.852,50 and 12,5 where English ones write
 * 1,852.50 and 12.5. Where both separators appear, the last one is the
 * decimal point. A lone comma followed by one or two digits is a decimal
 * comma; otherwise a comma groups thousands. Currency codes, symbols, spaces
 * and a trailing % are ignored.
 *
 * @example
 *   parseLooseNumber('1.852,50'); // 1852.5
 *   parseLooseNumber('12,5 %'); // 12.5
 *   parseLooseNumber('EUR 1,852.50'); // 1852.5
 *   parseLooseNumber('NV'); // null
 *
 * @param value - The printed figure
 * @returns The number, or null when the text is not a figure
 */
const parseLooseNumber = (value: string) => {
  const cleaned = value.replace(/[^\d.,-]/g, '');
  if (!/\d/.test(cleaned)) return null;

  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  let normalised = cleaned;

  if (lastComma >= 0 && lastDot >= 0) {
    normalised =
      lastComma > lastDot ? cleaned.replace(/\./g, '').replace(',', '.') : cleaned.replace(/,/g, '');
  } else if (lastComma >= 0) {
    normalised = /^-?\d+,\d{1,2}$/.test(cleaned) ? cleaned.replace(',', '.') : cleaned.replace(/,/g, '');
  } else if ((cleaned.match(/\./g) ?? []).length > 1) {
    normalised = cleaned.replace(/\./g, '');
  }

  const parsed = Number(normalised);
  return Number.isFinite(parsed) ? parsed : null;
};

export default parseLooseNumber;
