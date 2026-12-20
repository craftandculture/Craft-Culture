import normalizeLwin18 from '@/app/_lwin/utils/normalizeLwin18';

import generateLwin18 from './generateLwin18';

/**
 * The stock code a received line is booked under, for its labels and its stock
 *
 * One definition for both. The label screen printed `CASE-<lwin as sent>` (a
 * compact 18-digit LWIN, or the product name when there was none) while the
 * receipt booked the dashed LWIN or a generated 8xxxxxx code, so the printed
 * labels were never claimed and the barcodes on the cases matched no stock.
 *
 * @example
 *   receivingLwin18({ lwin: '100727920150600750', productName: 'Margaux', bottlesPerCase: 6, bottleSizeMl: 750 });
 *   // '1007279-2015-06-00750'
 *
 * @returns The dashed LWIN18, or the generated code for a wine without one
 */
const receivingLwin18 = (params: {
  lwin?: string | null;
  productName: string;
  producer?: string | null;
  vintage?: number | null;
  bottlesPerCase: number;
  bottleSizeMl: number;
}) => {
  if (params.lwin) return normalizeLwin18(params.lwin) ?? params.lwin;
  return generateLwin18({
    productName: params.productName,
    producer: params.producer ?? undefined,
    vintage: params.vintage ?? undefined,
    bottlesPerCase: params.bottlesPerCase,
    bottleSizeMl: params.bottleSizeMl,
  });
};

export default receivingLwin18;
