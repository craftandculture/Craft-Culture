import pcoLinePack from './pcoLinePack';

/**
 * How many bottles a PCO line is for
 *
 * A line is counted in the pack sold: whole cases of their case size, and a
 * single bottle as a pack of one. A line with no case size takes the pack in
 * its LWIN18 (see pcoLinePack). Only a line with neither falls back to twelve,
 * the column's old default; the sales order refuses such a line rather than
 * guess, and lines can no longer be added without a pack.
 *
 * @example
 *   pcoLineBottles({ quantity: 2, caseConfig: 6 }); // 12
 *   pcoLineBottles({ quantity: 3, caseConfig: 1 }); // 3
 *   pcoLineBottles({ quantity: 1, caseConfig: null, lwin: '1012781-2016-03-00750' }); // 3
 *
 * @param line - The line's quantity, pack and LWIN
 * @returns The bottles on the line
 */
const pcoLineBottles = (line: {
  quantity: number;
  caseConfig: number | null | undefined;
  lwin?: string | null;
}) => {
  const pack = pcoLinePack(line) ?? 12;

  return Math.max(0, line.quantity) * pack;
};

export default pcoLineBottles;
