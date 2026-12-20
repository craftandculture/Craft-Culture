import { TRPCError } from '@trpc/server';

import pcoLinePack from './pcoLinePack';

/**
 * The pack a new line is sold in, or a refusal saying it is needed
 *
 * The pack decides the bottles, and so the handling fee and what the warehouse
 * picks. It defaulted to twelve when the caller sent none, so a single bottle
 * added without one was charged twelve bottles of handling. Now the caller's
 * pack is used, else the pack digits of the line's LWIN18, and with neither
 * the line is refused rather than guessed.
 *
 * @example
 *   requireNewLinePack({ caseConfig: undefined, lwin: '1012781-2016-06-00750', productName: 'Talbot' }); // 6
 *
 * @param line - The new line's pack, LWIN and name
 * @returns Bottles per unit
 * @throws TRPCError BAD_REQUEST when nothing says what the pack is
 */
const requireNewLinePack = (line: {
  caseConfig?: number | null;
  lwin?: string | null;
  productName: string;
}) => {
  const pack = pcoLinePack({ caseConfig: line.caseConfig, lwin: line.lwin });

  if (pack === null) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: `Say how many bottles each unit of ${line.productName} is (the case size, 1 for a single bottle).`,
    });
  }

  return pack;
};

export default requireNewLinePack;
