/** Heading for a quantity column that can hold cases and single bottles */
export const QTY_HEADING = 'Qty';

/**
 * Whether a pack is a single bottle
 *
 * A loose bottle is stored as a "case of 1" (LWIN18 pack `01`), so its case
 * count is a bottle count. A missing pack is treated as a case, never as a
 * single: an unknown pack read as bottles would understate real cases.
 *
 * @param caseConfig - Bottles per case on the stock row
 * @returns True only for a pack of exactly one
 */
export const isSinglePack = (caseConfig: number | null | undefined) =>
  caseConfig === 1;

/**
 * Whether an LWIN18 is the single-bottle pack (`1518834-2018-01-00750`)
 *
 * For lines that carry a code but no pack, such as Zoho order lines, whose
 * unit is always "Case" even for a single bottle.
 *
 * @param lwin18 - A dashed LWIN18
 * @returns True when the pack segment is 01
 */
export const isSingleLwin18 = (lwin18: string | null | undefined) =>
  (lwin18 ?? '').split('-')[2] === '01';

/**
 * How a stock quantity reads to a person: "3 cases" or "3 bottles"
 *
 * Stock rows count cases, and a single-bottle row's "cases" are bottles.
 * Printing that number under a Cases heading made three loose bottles read as
 * three cases on screens, labels and sheets alike. Every surface names the
 * unit through this one function, so the rule cannot drift between them. Only
 * the words change: the number is the stored one.
 *
 * @example
 *   describeStockQuantity(3, 1);  // { short: '3 btl', long: '3 bottles', ... }
 *   describeStockQuantity(3, 6);  // { short: '3 cs', long: '3 cases', bottles: 18, ... }
 *
 * @param quantity - The stored count (cases, or bottles for a pack of one)
 * @param caseConfig - Bottles per case on the stock row
 * @returns The unit, short and long labels, and the bottle count
 */
const describeStockQuantity = (
  quantity: number,
  caseConfig: number | null | undefined,
) => {
  const isSingle = isSinglePack(caseConfig);
  const perCase = caseConfig && caseConfig > 0 ? caseConfig : null;

  return {
    isSingle,
    /** Short unit for table cells: "btl" or "cs" */
    unit: isSingle ? ('btl' as const) : ('cs' as const),
    /** Long unit, agreeing with the number: "bottle", "bottles", "case", "cases" */
    unitLong: isSingle
      ? quantity === 1
        ? 'bottle'
        : 'bottles'
      : quantity === 1
        ? 'case'
        : 'cases',
    /** "3 btl" / "3 cs" */
    short: `${quantity} ${isSingle ? 'btl' : 'cs'}`,
    /** "3 bottles" / "1 case" */
    long: `${quantity} ${
      isSingle
        ? quantity === 1
          ? 'bottle'
          : 'bottles'
        : quantity === 1
          ? 'case'
          : 'cases'
    }`,
    /** Bottles held, where the pack is known */
    bottles: perCase ? quantity * perCase : null,
  };
};

export default describeStockQuantity;
