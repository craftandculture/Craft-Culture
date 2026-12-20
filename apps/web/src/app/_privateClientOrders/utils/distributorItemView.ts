import type {
  PrivateClientOrder,
  PrivateClientOrderItem,
} from '@/database/schema';
import { calculatePCOChain } from '@/lib/pricing/pricingEngine';
import type { PCOPricingVariables } from '@/lib/pricing/types';

import pcoLinePack from './pcoLinePack';
import soRatePerCase from './soRatePerCase';

/** The partner's own prices on a line, never sent to a distributor */
export type DistributorHiddenItemField = 'pricePerCaseUsd' | 'totalUsd';

/** A line as a distributor receives it */
export type DistributorOrderItem<T extends Partial<PrivateClientOrderItem>> =
  Omit<T, DistributorHiddenItemField> & {
    /** What the distributor pays C&C for one unit: the sales order's rate */
    distributorCostPerCaseUsd: number;
    /** What the distributor pays C&C for the line: rate × quantity */
    distributorCostTotalUsd: number;
    /** What the client pays for one unit, all in */
    clientPricePerCaseUsd: number;
    /** What the client pays for the line, all in */
    clientTotalUsd: number;
    /** The order is priced as one box, so the line has no price of its own */
    inBox: boolean;
  };

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * Split a total across weights in cents, the remainder on the last line
 *
 * Each share is rounded, and whatever the rounding left over goes on the last
 * line, so the lines always add up to the total exactly.
 *
 * @example
 *   splitCents(100, [1, 1, 1]); // [33.33, 33.33, 33.34]
 */
export const splitCents = (total: number, weights: number[]) => {
  const sum = weights.reduce((acc, weight) => acc + weight, 0);
  if (weights.length === 0) return [];

  const shares = weights.map((weight) =>
    sum > 0 ? round2((total * weight) / sum) : 0,
  );
  const allocated = shares
    .slice(0, -1)
    .reduce((acc, share) => acc + share, 0);
  shares[shares.length - 1] = sum > 0 ? round2(total - allocated) : 0;

  return shares;
};

/**
 * Order lines as a distributor may see them
 *
 * A line's own price is what the wine partner charges C&C. With the order's
 * landed duty free figure beside it, a distributor could work out C&C's margin,
 * so the partner price is removed here before the order leaves the server.
 *
 * In its place each line carries what the distributor pays C&C for it, worked
 * out exactly as the Zoho sales order rates it (`soRatePerCase`: the agreed
 * price ÷ (1 − C&C margin) plus handling on the unit's bottles), so the view
 * and the invoice agree line by line. It used to be the order's subtotal plus
 * its logistics spread by line value, which charged the distributor for the
 * transfer and their own logistics (neither is on C&C's invoice) and spread a
 * per-bottle fee by price, so a cheap six-pack carried less handling than a
 * dear single bottle.
 *
 * What the client pays is the order's total split by each line's own chain
 * (handling by bottles, not by value), in cents, with any rounding remainder
 * on the last line so the lines add up to the order's total.
 *
 * Without the order's pricing variables (they could not be loaded) the
 * distributor cost falls back to the subtotal split by line value.
 *
 * @example
 *   items: distributorItemView(items, order, variables),
 *
 * @param items - The order's lines
 * @param order - The order's totals and kind
 * @param variables - The order's effective PCO variables, if loaded
 * @returns The lines without the partner's prices
 */
const distributorItemView = <
  T extends Partial<PrivateClientOrderItem> & {
    totalUsd: number;
    quantity: number;
  },
>(
  items: T[],
  order: Pick<
    Partial<PrivateClientOrder>,
    'subtotalUsd' | 'logisticsUsd' | 'totalUsd' | 'orderKind'
  >,
  variables?: PCOPricingVariables | null,
): DistributorOrderItem<T>[] => {
  const linesValue = items.reduce(
    (sum, item) => sum + (Number(item.totalUsd) || 0),
    0,
  );
  const clientTotal = Number(order.totalUsd) || 0;
  const ownerDelivery = order.orderKind === 'owner_delivery';

  // A subscription box carries one price for the order and none on its lines
  const inBox = linesValue === 0 && clientTotal > 0;

  const packOf = (item: T) =>
    pcoLinePack({ caseConfig: item.caseConfig, lwin: item.lwin }) ?? 12;

  /* What each line costs the distributor per unit: the sales order's rate */
  const ratePerCase = items.map((item) => {
    const quantity = Number(item.quantity) || 0;

    if (variables) {
      return soRatePerCase(Number(item.pricePerCaseUsd) || 0, packOf(item), variables);
    }

    const share = linesValue > 0 ? (Number(item.totalUsd) || 0) / linesValue : 0;
    return quantity > 0
      ? round2(((Number(order.subtotalUsd) || 0) * share) / quantity)
      : 0;
  });

  /*
    The client's total, split by what each line's own chain charges the
    client: on an owner delivery the wine is the member's, so its value is
    left out, as the order's total leaves it out.
  */
  const clientWeights = items.map((item) => {
    const value = Number(item.totalUsd) || 0;
    if (!variables) return value;

    const quantity = Number(item.quantity) || 0;
    const chain = calculatePCOChain(value, variables, quantity * packOf(item));
    return Math.max(0, ownerDelivery ? chain.finalPriceUsd - value : chain.finalPriceUsd);
  });
  const clientTotals = inBox
    ? items.map(() => 0)
    : splitCents(clientTotal, clientWeights);

  return items.map((item, index) => {
    const {
      pricePerCaseUsd: _partnerPrice,
      totalUsd: _lineValue,
      ...visible
    } = item;
    const quantity = Number(item.quantity) || 0;
    const rate = ratePerCase[index] ?? 0;
    const lineClientTotal = clientTotals[index] ?? 0;

    return {
      ...visible,
      distributorCostPerCaseUsd: rate,
      distributorCostTotalUsd: round2(rate * quantity),
      clientPricePerCaseUsd:
        quantity > 0 ? round2(lineClientTotal / quantity) : 0,
      clientTotalUsd: lineClientTotal,
      inBox,
    } as DistributorOrderItem<T>;
  });
};

export default distributorItemView;
