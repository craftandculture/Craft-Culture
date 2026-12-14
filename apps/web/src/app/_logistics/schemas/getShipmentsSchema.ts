import { z } from 'zod';

import { SHIPMENT_DUE_KEYS } from '../utils/shipmentDueKeys';
import { SHIPMENT_STATUS_KEYS } from '../utils/shipmentStatuses';

/** Groups of statuses the shipments list filters and counts by */
export const SHIPMENT_STAGE_GROUPS = {
  active: ['draft', 'booked', 'picked_up', 'in_transit', 'arrived_port', 'customs_clearance', 'cleared', 'at_warehouse', 'partially_received'],
  on_the_way: ['booked', 'picked_up', 'in_transit'],
  port_customs: ['arrived_port', 'customs_clearance', 'cleared'],
  warehouse: ['at_warehouse', 'partially_received'],
  draft: ['draft'],
  done: ['dispatched', 'delivered'],
  cancelled: ['cancelled'],
} as const;

export type ShipmentStageGroup = keyof typeof SHIPMENT_STAGE_GROUPS;

/**
 * Schema for listing shipments with pagination and filters
 */
const getShipmentsSchema = z.object({
  limit: z.number().min(1).max(100).default(20),
  cursor: z.number().min(0).default(0),
  search: z.string().optional(),
  status: z.enum(SHIPMENT_STATUS_KEYS).optional(),
  /** A group of statuses, as the list's tiles show them */
  stage: z.enum(Object.keys(SHIPMENT_STAGE_GROUPS) as [ShipmentStageGroup, ...ShipmentStageGroup[]]).optional(),
  /** Several groups at once, e.g. active plus delivered; ignored when `stage` is given */
  stages: z.array(z.enum(Object.keys(SHIPMENT_STAGE_GROUPS) as [ShipmentStageGroup, ...ShipmentStageGroup[]])).optional(),
  type: z.enum(['inbound', 'outbound', 're_export', 'mainland_transfer']).optional(),
  transportMode: z.enum(['sea_fcl', 'sea_lcl', 'air', 'road']).optional(),
  partnerId: z.string().uuid().optional(),
  /** me = shipments whose next action is the viewer's; a user id = that person's */
  owner: z.union([z.literal('me'), z.string().uuid()]).optional(),
  /** Late, shipping or arriving within seven days, as the timing tiles show them */
  due: z.enum(SHIPMENT_DUE_KEYS).optional(),
  /** Only shipments on their way with no news for 48 hours */
  noNews: z.boolean().optional(),
  /**
   * newest = most recently opened first; eta = soonest arrival first, undated
   * last; priority = in the list's groups (late or quiet, this week, on the
   * way, warehouse, drafts, delivered, cancelled), soonest first within each
   */
  sort: z.enum(['newest', 'eta', 'priority']).default('newest'),
});

export default getShipmentsSchema;
