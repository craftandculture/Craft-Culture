export interface PackMismatchRow {
  caseConfig: number | null;
  bottleSize: string | null;
  vintage: number | null;
  quantityCases: number;
  openBottles: number;
  /** What the LWIN's own digits say */
  lwinPack: number;
  lwinSizeMl: number;
  lwinVintage: number;
}

/**
 * The bottle size a stock row records, in millilitres
 *
 * '75cl' and '750ml' are the same bottle written two ways, so compare in
 * millilitres rather than as text. The decimal point counts: stripping it read
 * a half bottle's '37.5cl' as 3750ml (Noble Late Harvest, 4 Nov).
 */
const sizeInMl = (bottleSize: string | null) => {
  const size = (bottleSize ?? '').match(/(\d+(?:[.,]\d+)?)\s*(ml|cl|l)?/i);
  const amount = size ? Number(size[1]!.replace(',', '.')) : 0;
  const unit = size?.[2]?.toLowerCase();

  return Math.round(unit === 'cl' ? amount * 10 : unit === 'l' ? amount * 1000 : amount);
};

/**
 * How a stock row disagrees with its own LWIN-18, in words
 *
 * An LWIN-18 states the pack, the vintage and the bottle size in its own
 * digits, so every stock row carrying one can be checked against itself. The
 * one rule behind the Pack mismatches list and the stock checker, so the two
 * can never count differently.
 *
 * @example
 *   describePackMismatch({ caseConfig: 6, lwinPack: 12, ... }).differs;
 *   // ['stock is filed as 6 to a case, its LWIN says 12']
 *
 * @param row - The row's pack, size and vintage, and what its LWIN says
 * @returns The disagreements, and the bottle count by each reading
 */
const describePackMismatch = (row: PackMismatchRow) => {
  const differs: string[] = [];

  if (row.caseConfig && row.caseConfig !== row.lwinPack) {
    differs.push(`stock is filed as ${row.caseConfig} to a case, its LWIN says ${row.lwinPack}`);
  }

  const rowSizeMl = sizeInMl(row.bottleSize);

  if (rowSizeMl > 0 && rowSizeMl !== row.lwinSizeMl) {
    differs.push(`bottle is ${rowSizeMl}ml, its LWIN says ${row.lwinSizeMl}ml`);
  }

  if (
    row.vintage &&
    row.lwinVintage !== 0 &&
    row.lwinVintage !== 1000 &&
    row.vintage !== row.lwinVintage
  ) {
    differs.push(`vintage is ${row.vintage}, its LWIN says ${row.lwinVintage}`);
  }

  return {
    differs,
    bottlesByRow: row.quantityCases * (row.caseConfig ?? 0) + row.openBottles,
    bottlesByLwin: row.quantityCases * row.lwinPack + row.openBottles,
  };
};

export default describePackMismatch;
