import parseSkuPack from '@/app/_wms/utils/parseSkuPack';

/**
 * The pack a PCO line is sold in: bottles per unit of its quantity
 *
 * The line's own case size first. Where none was recorded, the pack digits of
 * its LWIN18 (`1012781-2016-06-00750` is a 6). Where neither says, the pack is
 * unknown and null comes back: it used to be read as a case of twelve, so a
 * single bottle added without a pack was charged twelve bottles of handling.
 *
 * @example
 *   pcoLinePack({ caseConfig: 3, lwin: null }); // 3
 *   pcoLinePack({ caseConfig: null, lwin: '1012781-2016-06-00750' }); // 6
 *   pcoLinePack({ caseConfig: null, lwin: null }); // null
 *
 * @param line - The line's case size and LWIN
 * @returns Bottles per unit, or null when nothing says
 */
const pcoLinePack = (line: {
  caseConfig: number | null | undefined;
  lwin?: string | null;
}) => {
  if (line.caseConfig && line.caseConfig > 0) return line.caseConfig;

  return parseSkuPack(line.lwin)?.pack ?? null;
};

export default pcoLinePack;
