import { getOrderPCOVariables } from '@/app/_pricing/data/getOrderPricingOverrides';
import { getPCOVariables } from '@/app/_pricing/data/getPricingConfig';
import logger from '@/utils/logger';

/**
 * An order's effective PCO variables, or null when they cannot be loaded
 *
 * Order override, then partner override, then the global variables: the same
 * resolution the order's totals and its sales order use. For views that can
 * fall back to something rougher rather than fail.
 *
 * @example
 *   const variables = await loadOrderPCOVariables(order.id, order.partnerId);
 *
 * @param orderId - The private client order
 * @param partnerId - The order's partner
 * @returns The variables, or null
 */
const loadOrderPCOVariables = async (orderId: string, partnerId: string | null) => {
  try {
    const globalVariables = await getPCOVariables();
    if (!globalVariables) return null;

    return await getOrderPCOVariables(orderId, partnerId, globalVariables);
  } catch (error) {
    logger.warn('[PCO] Could not load the order pricing variables', {
      orderId,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
};

export default loadOrderPCOVariables;
